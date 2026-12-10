"""Follows every session's transcript and publishes task and agent snapshots.

A tracker is built from the session's persisted events the first time it is needed (after
a restart too; `restore.py`) without publishing, then catches up on new events, which the
bus hands over as they are stored, publishing what changed:
`session.tasks` when the task list changes, `session.agents` (agents and the background
summary) stored when an agent or background command starts or finishes and ephemeral for
activity.
"""

import asyncio
from collections.abc import Mapping, Sequence

from pydantic import BaseModel, JsonValue

from nestd.events import types
from nestd.events.bus import EventBus, Newest
from nestd.events.models import Event
from nestd.providers.base import MessageBlock
from nestd.tracking.agents import Change
from nestd.tracking.models import BackgroundSummary, TrackedAgent, TrackedTask
from nestd.tracking.restore import load_tracker, replayed, tasks_in
from nestd.tracking.tracker import TRACKED, SessionTracker

# The blocks of messages still at hand, by event id.
type Blocks = Mapping[int, list[MessageBlock]]

MAX_ARRIVED = 500
# What tells whether a chat's last published task list is still the one it shows.
_LISTING = (
    types.SESSION_TASKS,
    types.SESSION_AGENTS,
    types.SESSION_MESSAGE,
    types.SESSION_USER_MESSAGE,
    types.SESSION_PLAN,
    types.SESSION_REWOUND,
)


class TrackingSnapshot(BaseModel):
    tasks: list[TrackedTask]
    agents: list[TrackedAgent]
    background: BackgroundSummary


class Tracking:
    def __init__(self, bus: EventBus) -> None:
        self._bus = bus
        self._trackers: dict[str, SessionTracker] = {}
        # One lock per session serializes its catching up, so no event is applied twice,
        # while one chat's first replay never holds up another's live updates (B177.8.3).
        # A lock outlives `forget`, as a waiter may still be about to take it.
        self._locks: dict[str, asyncio.Lock] = {}
        # The events each tracker has still to apply. Too many, in a chat that nobody asks
        # about meanwhile, are let go (None) and read from the database after all.
        self._arrived: dict[str, list[Event] | None] = {}
        bus.listen(TRACKED, self._arrive)

    def _arrive(self, event: Event) -> None:
        arrived = None if event.session_id is None else self._arrived.get(event.session_id)
        if arrived is None:
            return
        arrived.append(event)
        if len(arrived) > MAX_ARRIVED:
            self._arrived[str(event.session_id)] = None

    def _lock(self, session_id: str) -> asyncio.Lock:
        lock = self._locks.get(session_id)
        if lock is None:
            lock = self._locks[session_id] = asyncio.Lock()
        return lock

    async def sync(self, session_id: str, blocks: Blocks | None = None) -> SessionTracker:
        """The session's tracker, up to date. `blocks` are the messages just published, by
        event id, which are then not read from their events again."""
        async with self._lock(session_id):
            tracker = self._trackers.get(session_id)
            if tracker is None:
                # Followed from before the read, so nothing stored during it is missed.
                self._arrived[session_id] = []
                tracker = await load_tracker(self._bus, session_id)
                self._trackers[session_id] = tracker
                return tracker
            tasks_changed, change = await self._catch_up(session_id, tracker, blocks or {})
            if tracker.restored and tracker.tasks.missed:
                # About a task hidden before the restart: only every event tells of it.
                tracker = self._trackers[session_id] = await replayed(self._bus, session_id)
                tasks_changed = True
            await self._publish(session_id, tracker, tasks_changed, change)
            return tracker

    async def _catch_up(
        self, session_id: str, tracker: SessionTracker, blocks: Blocks
    ) -> tuple[bool, Change]:
        events = self._arrived.get(session_id)
        self._arrived[session_id] = []
        if events is None:
            events = await self._bus.session_events(
                session_id, tracker.last_event_id, types=TRACKED
            )
        tasks_changed, change = False, Change.NONE
        for event in events:
            if event.id is None or event.id <= tracker.last_event_id:
                continue
            tasks, agents = tracker.apply(event, blocks.get(event.id))
            tasks_changed, change = tasks_changed or tasks, max(change, agents)
        return tasks_changed, change

    def forget(self, session_id: str) -> None:
        """Drop a deleted session's tracker (IMP-13)."""
        self._trackers.pop(session_id, None)
        self._arrived.pop(session_id, None)

    async def visible_tasks(self, session_ids: Sequence[str]) -> dict[str, list[TrackedTask]]:
        """Each chat's visible task list. A chat nobody opened since the start has its last
        published list, all read in one query (B177.8.14); it is built as `sync` does only
        where the list may have changed since."""
        unopened = [chat for chat in session_ids if chat not in self._trackers]
        listed = await self._published_tasks(unopened) if unopened else {}
        return {
            chat: listed[chat] if chat in listed else (await self.sync(chat)).tasks.snapshot()
            for chat in session_ids
        }

    async def _published_tasks(self, session_ids: list[str]) -> dict[str, list[TrackedTask]]:
        """The last published list of each chat that still shows it."""
        newest: dict[str, dict[str, Newest]] = {chat: {} for chat in session_ids}
        for event in await self._bus.newest_of(session_ids, _LISTING):
            newest[event.session_id][event.type] = event
        listed: dict[str, list[TrackedTask]] = {}
        for chat, events in newest.items():
            published = events.get(types.SESSION_TASKS)
            tasks = [] if published is None else tasks_in(published.payload)
            if tasks is None:
                continue
            ids = {kind: event.id for kind, event in events.items()}
            synced = max(ids.get(types.SESSION_TASKS, 0), ids.get(types.SESSION_AGENTS, 0))
            since = synced if published is None else published.id
            replacing = (types.SESSION_PLAN, types.SESSION_REWOUND)
            if tasks:
                replacing = (*replacing, types.SESSION_USER_MESSAGE)
            changed = ids.get(types.SESSION_MESSAGE, 0) > synced
            if not changed and all(ids.get(kind, 0) <= since for kind in replacing):
                listed[chat] = tasks
        return listed

    async def snapshot(self, session_id: str) -> TrackingSnapshot:
        tracker = await self.sync(session_id)
        return TrackingSnapshot(
            tasks=tracker.tasks.snapshot(),
            agents=tracker.agents.snapshot(),
            background=tracker.agents.background(),
        )

    async def summary(self, session_id: str) -> str | None:
        return (await self.sync(session_id)).summary

    async def stop_stale(self) -> list[str]:
        """On start: background work a previous process left running ended with it (B-19).
        It is reported stopped, as when a run ends, and the agents are announced again.
        Returns the chats whose helpers were among it (B133).
        """
        helped: list[str] = []
        for event in await self._bus.latest_of_each_session(types.SESSION_AGENTS):
            background = event.payload.get("background")
            if isinstance(background, dict) and background.get("running"):
                session_id = str(event.session_id)
                if await self._stop_stale(session_id):
                    helped.append(session_id)
        return helped

    async def _stop_stale(self, session_id: str) -> bool:
        """Whether a helper was among what it stopped."""
        tracker = await self.sync(session_id)
        helpers = tracker.agents.helpers_working()
        for update in tracker.agents.stale():
            await self._bus.publish(
                types.SESSION_AGENT_TASK, update.model_dump(mode="json"), session_id
            )
        async with self._lock(session_id):
            await self._catch_up(session_id, tracker, {})
            await self._publish(session_id, tracker, False, Change.LIFECYCLE)
        return helpers

    async def _publish(
        self, session_id: str, tracker: SessionTracker, tasks_changed: bool, change: Change
    ) -> None:
        if tasks_changed or (tracker.tasks_unpublished and change is Change.LIFECYCLE):
            # Before the agents: whoever restores from those can count on the list's.
            tracker.tasks_unpublished = False
            tasks: list[JsonValue] = [t.model_dump(mode="json") for t in tracker.tasks.snapshot()]
            await self._bus.publish(types.SESSION_TASKS, {"tasks": tasks}, session_id)
        if change is Change.NONE:
            return
        snapshot: list[JsonValue] = [a.model_dump(mode="json") for a in tracker.agents.snapshot()]
        agents: dict[str, JsonValue] = {
            "agents": snapshot,
            "background": tracker.agents.background().model_dump(mode="json"),
        }
        if change is Change.LIFECYCLE:
            await self._bus.publish(types.SESSION_AGENTS, agents, session_id)
        else:
            await self._bus.publish_ephemeral(types.SESSION_AGENTS, agents, session_id)
