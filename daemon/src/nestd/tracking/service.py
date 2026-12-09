"""Follows every session's transcript and publishes task and agent snapshots.

A tracker is built from the session's persisted events the first time it is needed (after
a restart too) without publishing, then catches up on new events, publishing what changed:
`session.tasks` when the task list changes, `session.agents` (agents and the background
summary) stored when an agent or background command starts or finishes and ephemeral for
activity.
"""

import asyncio

from pydantic import BaseModel, JsonValue

from nestd.events import types
from nestd.events.bus import EventBus
from nestd.tracking.agents import Change
from nestd.tracking.models import BackgroundSummary, TrackedAgent, TrackedTask
from nestd.tracking.tracker import SessionTracker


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

    def _lock(self, session_id: str) -> asyncio.Lock:
        lock = self._locks.get(session_id)
        if lock is None:
            lock = self._locks[session_id] = asyncio.Lock()
        return lock

    async def sync(self, session_id: str) -> SessionTracker:
        async with self._lock(session_id):
            tracker = self._trackers.get(session_id)
            if tracker is None:
                tracker = self._trackers[session_id] = SessionTracker()
                for event in await self._bus.session_events(session_id):
                    tracker.apply(event)
                return tracker
            tasks_changed, change = False, Change.NONE
            for event in await self._bus.session_events(session_id, tracker.last_event_id):
                tasks, agents = tracker.apply(event)
                tasks_changed, change = tasks_changed or tasks, max(change, agents)
            await self._publish(session_id, tracker, tasks_changed, change)
            return tracker

    def forget(self, session_id: str) -> None:
        """Drop a deleted session's tracker (IMP-13)."""
        self._trackers.pop(session_id, None)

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
            for event in await self._bus.session_events(session_id, tracker.last_event_id):
                tracker.apply(event)
            await self._publish(session_id, tracker, False, Change.LIFECYCLE)
        return helpers

    async def _publish(
        self, session_id: str, tracker: SessionTracker, tasks_changed: bool, change: Change
    ) -> None:
        if tasks_changed:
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
