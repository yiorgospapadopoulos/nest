import asyncio
import sqlite3
from collections.abc import Collection
from datetime import timedelta
from typing import Any

import pytest
from pydantic import JsonValue

from nestd.events import types
from nestd.events.bus import EventBus
from nestd.events.models import Event
from nestd.providers.base import AgentTask, TextBlock
from nestd.storage.db import Database, Params
from nestd.tracking.service import MAX_ARRIVED, Tracking
from nestd.tracking.tracker import SessionTracker
from tests.async_support import until
from tests.fakes import FakeClock
from tests.tracking_fixture import (
    create_task,
    message,
    start_agent_message,
    text,
    tool_result,
    tool_use,
    transcript,
    update_task,
)

_SNAPSHOT_TYPES = (types.SESSION_TASKS, types.SESSION_AGENTS)


async def publish_all(bus: EventBus, events: list[tuple[str, dict[str, JsonValue]]]) -> None:
    for event_type, payload in events:
        await bus.publish(event_type, payload, "s1")


class Collector:
    """Everything published on the bus, up to a marker event."""

    def __init__(self, bus: EventBus) -> None:
        self.bus = bus
        self.seen: list[Event] = []
        self.task = asyncio.create_task(self._collect())

    async def _collect(self) -> None:
        async for event in self.bus.subscribe():
            self.seen.append(event)

    async def until_marker(self) -> list[Event]:
        await self.bus.publish_ephemeral("marker", {})
        await until(lambda: bool(self.seen) and self.seen[-1].type == "marker")
        seen, self.seen = self.seen[:-1], []
        return seen


async def test_sync_loads_history_quietly_then_publishes_changes(
    db: Database, clock: FakeClock
) -> None:
    bus = EventBus(db, clock)
    tracking = Tracking(bus)
    use, result = create_task(1, "One", "Doing one")
    await publish_all(
        bus,
        [
            (types.SESSION_CREATED, {"session": {"cwd": None}}),
            (types.SESSION_STATE, {"state": "running", "error": None}),
            (types.SESSION_MESSAGE, use),
        ],
    )

    collector = Collector(bus)
    await until(lambda: bus.subscriber_count == 1)
    await tracking.sync("s1")
    quiet = await collector.until_marker()
    await publish_all(bus, [(types.SESSION_MESSAGE, result)])
    await tracking.sync("s1")
    await publish_all(bus, [(types.SESSION_MESSAGE, message(tool_use("b", "Bash", {})))])
    await tracking.sync("s1")
    await publish_all(bus, [(types.SESSION_MESSAGE, start_agent_message("a1"))])
    await tracking.sync("s1")
    await publish_all(bus, [(types.SESSION_MESSAGE, message(text("All done.")))])
    await tracking.sync("s1")
    published = [e for e in await collector.until_marker() if e.type != types.SESSION_MESSAGE]
    collector.task.cancel()

    assert quiet == []
    assert [(e.type, e.id is not None) for e in published] == [
        (types.SESSION_TASKS, True),
        (types.SESSION_AGENTS, False),  # the task's result: activity only
        (types.SESSION_AGENTS, False),
        (types.SESSION_AGENTS, True),  # a subagent started
    ]
    tasks = published[0].payload["tasks"]
    assert isinstance(tasks, list)
    assert [t["subject"] for t in tasks] == ["One"]  # pyright: ignore[reportIndexIssue, reportArgumentType, reportCallIssue, reportOptionalSubscript]
    agents = published[-1].payload["agents"]
    assert isinstance(agents, list)
    assert [a["id"] for a in agents] == ["main", "a1"]  # pyright: ignore[reportIndexIssue, reportArgumentType, reportCallIssue, reportOptionalSubscript]
    summary = published[-1].payload["background"]
    assert isinstance(summary, dict)
    assert (summary["running"], summary["completed"]) == (1, 0)
    snapshot = await tracking.snapshot("s1")
    assert [item.id for item in snapshot.background.items] == ["a1"]
    assert [t.id for t in snapshot.tasks] == ["1"]
    assert [a.id for a in snapshot.agents] == ["main", "a1"]
    assert await tracking.summary("s1") == "All done."


async def test_an_unknown_session_has_only_the_main_agent(db: Database, clock: FakeClock) -> None:
    snapshot = await Tracking(EventBus(db, clock)).snapshot("nobody")

    assert snapshot.tasks == []
    assert [a.id for a in snapshot.agents] == ["main"]
    assert snapshot.background.model_dump() == {"running": 0, "completed": 0, "items": []}


async def test_work_left_running_by_a_previous_process_is_stopped_and_announced(
    db: Database, clock: FakeClock
) -> None:
    """B-19: the agent process is gone after a restart, and what it ran with it."""
    bus = EventBus(db, clock)
    before = Tracking(bus)  # the previous daemon process
    started = AgentTask(task_id="t1", phase="started", tool_use_id="a1", background=True)
    command = AgentTask(task_id="t2", phase="started", tool_use_id="b1", background=True)
    for session_id in ("s1", "s2"):
        await bus.publish(types.SESSION_CREATED, {"session": {"cwd": None}}, session_id)
        await before.sync(session_id)
    for event_type, payload in [
        (types.SESSION_STATE, {"state": "running", "error": None}),
        (types.SESSION_MESSAGE, start_agent_message("a1", run_in_background=True)),
        (types.SESSION_AGENT_TASK, started.model_dump(mode="json")),
        (
            types.SESSION_MESSAGE,
            message(tool_use("b1", "Bash", {"command": "make watch", "run_in_background": True})),
        ),
        (types.SESSION_AGENT_TASK, command.model_dump(mode="json")),
        (types.SESSION_STATE, {"state": "idle", "error": None}),
    ]:
        for session_id in ("s1", "s2"):
            await bus.publish(event_type, payload, session_id)
            await before.sync(session_id)
    # s2's work finished before the restart.
    for task_id in ("t1", "t2"):
        finished = AgentTask(task_id=task_id, phase="finished", status="completed")
        await bus.publish(types.SESSION_AGENT_TASK, finished.model_dump(mode="json"), "s2")
    await before.sync("s2")
    last = await bus.last_id()

    after = Tracking(bus)
    await after.stop_stale()
    await after.stop_stale()

    new = [e for e in await bus.session_events("s1") if e.id is not None and e.id > last]
    assert [(e.type, e.payload.get("task_id"), e.payload.get("status")) for e in new] == [
        (types.SESSION_AGENT_TASK, "t1", "stopped"),
        (types.SESSION_AGENT_TASK, "t2", "stopped"),
        (types.SESSION_AGENTS, None, None),
    ]
    summary = new[-1].payload["background"]
    assert isinstance(summary, dict)
    assert (summary["running"], summary["completed"]) == (0, 2)
    assert [e.id for e in await bus.session_events("s2") if e.id and e.id > last] == []
    assert (await after.snapshot("s1")).background.running == 0


async def test_a_background_agent_waiting_on_its_own_work_stays_running(
    db: Database, clock: FakeClock
) -> None:
    bus = EventBus(db, clock)
    tracking = Tracking(bus)
    started = AgentTask(task_id="t1", phase="started", tool_use_id="a1", background=True)
    paused = AgentTask(task_id="t1", phase="finished", status="completed", waiting=True)
    done = AgentTask(task_id="t1", phase="finished", status="completed")
    await publish_all(
        bus,
        [
            (types.SESSION_CREATED, {"session": {"cwd": None}}),
            (types.SESSION_STATE, {"state": "running", "error": None}),
            (types.SESSION_MESSAGE, start_agent_message("a1", run_in_background=True)),
            (types.SESSION_AGENT_TASK, started.model_dump(mode="json")),
            (types.SESSION_AGENT_TASK, paused.model_dump(mode="json")),
        ],
    )
    await tracking.sync("s1")
    waiting = (await tracking.snapshot("s1")).background
    await publish_all(bus, [(types.SESSION_AGENT_TASK, done.model_dump(mode="json"))])
    await tracking.sync("s1")
    finished = (await tracking.snapshot("s1")).background

    assert (waiting.running, waiting.completed) == (1, 0)
    assert (finished.running, finished.completed) == (0, 1)


async def test_a_forgotten_session_is_read_again_from_its_events(
    db: Database, clock: FakeClock
) -> None:
    """IMP-13: a purged session's tracker is dropped with its events."""
    bus = EventBus(db, clock)
    tracking = Tracking(bus)
    await publish_all(bus, [(types.SESSION_MESSAGE, part) for part in create_task(1, "One", "x")])
    assert [t.id for t in (await tracking.snapshot("s1")).tasks] == ["1"]
    await db.execute("DELETE FROM events WHERE session_id = ?", ("s1",))

    tracking.forget("s1")

    assert (await tracking.snapshot("s1")).tasks == []
    tracking.forget("never-seen")


async def test_the_next_user_message_publishes_the_cleared_list_once(
    db: Database, clock: FakeClock
) -> None:
    bus = EventBus(db, clock)
    tracking = Tracking(bus)
    await publish_all(bus, [(types.SESSION_MESSAGE, part) for part in create_task(1, "One", "x")])
    await tracking.sync("s1")
    collector = Collector(bus)
    await until(lambda: bus.subscriber_count == 1)

    for _ in range(2):
        await publish_all(bus, [(types.SESSION_USER_MESSAGE, {"text": "Next", "attachments": []})])
        await tracking.sync("s1")
    published = [e for e in await collector.until_marker() if e.type == types.SESSION_TASKS]
    collector.task.cancel()

    assert [(e.payload, e.id is not None) for e in published] == [({"tasks": []}, True)]
    assert (await tracking.snapshot("s1")).tasks == []


async def test_a_restarted_daemon_rebuilds_the_same_visible_list(
    db: Database, clock: FakeClock
) -> None:
    bus = EventBus(db, clock)
    before = Tracking(bus)
    old = [part for n in (1, 2) for part in create_task(n, f"Old {n}", "x")]
    await publish_all(bus, [(types.SESSION_MESSAGE, part) for part in old])
    await before.sync("s1")
    await publish_all(
        bus,
        [
            (types.SESSION_USER_MESSAGE, {"text": "Next", "attachments": []}),
            *((types.SESSION_MESSAGE, part) for part in create_task(1, "New 1", "y")),
        ],
    )
    live = (await before.snapshot("s1")).tasks

    rebuilt = (await Tracking(bus).snapshot("s1")).tasks

    assert [(t.id, t.subject) for t in live] == [("1", "New 1")]
    assert rebuilt == live


async def test_one_sessions_slow_replay_does_not_hold_up_another(
    db: Database, clock: FakeClock, monkeypatch: pytest.MonkeyPatch
) -> None:
    """B177.8.3: the locks are per session, so a long first replay blocks only its own."""
    bus = EventBus(db, clock)
    tracking = Tracking(bus)
    await bus.publish(types.SESSION_CREATED, {"session": {"cwd": None}}, "slow")
    await bus.publish(types.SESSION_CREATED, {"session": {"cwd": None}}, "fast")
    release = asyncio.Event()
    real = bus.session_events

    async def held(
        session_id: str, after_id: int = 0, *, types: Collection[str] | None = None
    ) -> list[Event]:
        if session_id == "slow":
            await release.wait()
        return await real(session_id, after_id, types=types)

    monkeypatch.setattr(bus, "session_events", held)
    slow = asyncio.create_task(tracking.sync("slow"))
    await asyncio.sleep(0)

    fast = await asyncio.wait_for(tracking.sync("fast"), timeout=2)
    release.set()

    assert fast.last_event_id == 2
    assert (await slow).last_event_id == 1


def task_event(**fields: JsonValue) -> tuple[str, dict[str, JsonValue]]:
    return types.SESSION_AGENT_TASK, AgentTask.model_validate(fields).model_dump(mode="json")


def state(value: str) -> tuple[str, dict[str, JsonValue]]:
    return types.SESSION_STATE, {"state": value, "error": None}


def said(*messages: dict[str, JsonValue]) -> list[tuple[str, dict[str, JsonValue]]]:
    return [(types.SESSION_MESSAGE, part) for part in messages]


def user(origin: str | None = None) -> tuple[str, dict[str, JsonValue]]:
    return types.SESSION_USER_MESSAGE, {"text": "Next", "attachments": [], "origin": origin}


def busy_chat() -> list[tuple[str, dict[str, JsonValue]]]:
    """A chat with everything a tracker follows, over several turns."""
    watch: dict[str, JsonValue] = {"command": "make watch", "run_in_background": True}
    return [
        *transcript(),
        user(),
        state("running"),
        # Two tasks made at once: the results come after both calls.
        *said(create_task(1, "New one", "x")[0], create_task(2, "New two", "y")[0]),
        *said(create_task(2, "New two", "y")[1], create_task(1, "New one", "x")[1]),
        *said(start_agent_message("a1", run_in_background=True)),
        task_event(task_id="t1", phase="started", tool_use_id="a1", background=True),
        *said(message(tool_result("a1", "Async agent launched successfully"))),
        *said(message(tool_use("r1", "Read", {"file_path": "x.py"}), parent="a1")),
        *said(message(tool_use("b1", "Bash", watch))),
        task_event(
            task_id="t2", phase="started", tool_use_id="b1", background=True, task_type="local_bash"
        ),
        *said(message(text("Both run on."))),
        state("idle"),
        task_event(task_id="t1", phase="finished", status="completed"),
        task_event(task_id="t2", phase="finished", status="stopped"),
        user("autopilot"),
        state("running"),
        *said(*update_task("u1", "1", "completed")),
        # A message continues the first subagent.
        task_event(task_id="t1", phase="started", tool_use_id="m1", background=True),
        task_event(task_id="t1", phase="finished", status="completed"),
        # A command that moves to the background while it runs.
        *said(message(tool_use("b2", "Bash", {"command": "make slow"}))),
        task_event(task_id="t3", phase="started", tool_use_id="b2", task_type="local_bash"),
        task_event(task_id="t3", phase="backgrounded"),
        task_event(task_id="t3", phase="finished", status="completed"),
        state("idle"),
        user(),
        state("running"),
        # About a task of the turn before, hidden since.
        *said(*update_task("u2", "2", "in_progress")),
        (
            types.SESSION_PLAN,
            {"steps": [{"text": "Plan", "status": "pending"}], "parent_tool_use_id": None},
        ),
        state("interrupted"),
        user(),
        state("running"),
        *said(message(text("The end."))),
        state("idle"),
    ]


async def full_replay(bus: EventBus) -> SessionTracker:
    tracker = SessionTracker()
    for event in await bus.session_events("s1"):
        tracker.apply(event)
    return tracker


def shown(tracker: SessionTracker) -> dict[str, object]:
    return {
        "tasks": tracker.tasks.snapshot(),
        "agents": tracker.agents.snapshot(),
        "background": tracker.agents.background(),
        "summary": tracker.summary,
    }


@pytest.mark.parametrize("stop", range(1, len(busy_chat()) + 1))
async def test_a_restart_anywhere_changes_nothing_a_chat_shows(
    db: Database, clock: FakeClock, stop: int
) -> None:
    """B177.8.14: a tracker restored from the stored snapshots is the one that a replay of
    every event gives, and stays so as the chat goes on."""
    bus = EventBus(db, clock)
    events = busy_chat()
    before = Tracking(bus)
    for event_type, payload in events[:stop]:
        clock.advance(timedelta(seconds=1))
        await bus.publish(event_type, payload, "s1")
        await before.sync("s1")

    after = Tracking(bus)
    assert (await after.visible_tasks(["s1"]))["s1"] == (await full_replay(bus)).tasks.snapshot()
    assert shown(await after.sync("s1")) == shown(await full_replay(bus))
    for event_type, payload in events[stop:]:
        clock.advance(timedelta(seconds=1))
        await bus.publish(event_type, payload, "s1")
        await after.sync("s1")
    assert shown(await after.sync("s1")) == shown(await full_replay(bus))


async def test_a_long_chat_is_restored_without_reading_its_messages(
    db: Database, clock: FakeClock, monkeypatch: pytest.MonkeyPatch
) -> None:
    bus = EventBus(db, clock)
    before = Tracking(bus)
    await publish_all(bus, said(*(message(text(f"Line {n}")) for n in range(300))))
    for event in (*said(*create_task(1, "One", "x")), state("running"), state("idle")):
        await publish_all(bus, [event])
        await before.sync("s1")
    read: list[Event] = []
    real = bus.session_events

    async def counted(*args: Any, **kwargs: Any) -> list[Event]:  # noqa: ANN401
        events = await real(*args, **kwargs)
        read.extend(events)
        return events

    monkeypatch.setattr(bus, "session_events", counted)
    tracker = await Tracking(bus).sync("s1")

    assert [task.subject for task in tracker.tasks.snapshot()] == ["One"]
    assert tracker.summary == "Line 299"
    assert len(read) < 30


async def test_every_chats_list_takes_one_query(
    db: Database, clock: FakeClock, monkeypatch: pytest.MonkeyPatch
) -> None:
    bus = EventBus(db, clock)
    before = Tracking(bus)
    chats = [f"chat {n}" for n in range(30)]
    for chat in chats:
        for event_type, payload in (*said(*create_task(1, chat, "x")), state("idle")):
            await bus.publish(event_type, payload, chat)
            await before.sync(chat)
    queries: list[str] = []
    real = db.fetch_all

    async def counted(sql: str, params: Params = ()) -> list[sqlite3.Row]:
        queries.append(sql)
        return await real(sql, params)

    monkeypatch.setattr(db, "fetch_all", counted)
    listed = await Tracking(bus).visible_tasks([*chats, "empty"])

    assert len(queries) == 1
    assert {chat: [task.subject for task in tasks] for chat, tasks in listed.items()} == {
        **{chat: [chat] for chat in chats},
        "empty": [],
    }


async def test_after_a_rewind_the_snapshots_are_not_trusted(db: Database, clock: FakeClock) -> None:
    """A subagent's end from the dropped part may be announced while the run opens again."""
    bus = EventBus(db, clock)
    before = Tracking(bus)
    await publish_all(bus, [(types.SESSION_CREATED, {"session": {"cwd": None}}), state("idle")])
    await before.sync("s1")
    for event in (user(), *said(*create_task(1, "Dropped", "x")), state("running"), state("idle")):
        await publish_all(bus, [event])
        await before.sync("s1")
    await db.execute("DELETE FROM events WHERE id > 2 AND type NOT IN (?, ?)", _SNAPSHOT_TYPES)
    await publish_all(bus, [(types.SESSION_REWOUND, {"message": 3, "through": 9})])

    after = Tracking(bus)
    assert await after.visible_tasks(["s1"]) == {"s1": []}
    assert shown(await after.sync("s1")) == shown(await full_replay(bus))


async def test_a_live_message_is_followed_without_the_database(
    db: Database, clock: FakeClock, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The message comes from memory, its blocks as the engine gave them."""
    bus = EventBus(db, clock)
    tracking = Tracking(bus)
    await publish_all(bus, [state("running")])
    await tracking.sync("s1")

    async def refused(*_: object, **__: object) -> list[Event]:
        raise AssertionError("read back from the database")

    monkeypatch.setattr(bus, "session_events", refused)
    stored = await bus.publish(
        types.SESSION_MESSAGE, {"blocks": "unread", "parent_tool_use_id": None}, "s1"
    )
    assert stored.id is not None
    tracker = await tracking.sync("s1", {stored.id: [TextBlock(text="Straight here")]})

    assert tracker.summary == "Straight here"


async def test_a_chat_nobody_asked_about_for_long_catches_up_from_the_database(
    db: Database, clock: FakeClock
) -> None:
    bus = EventBus(db, clock)
    tracking = Tracking(bus)
    await tracking.sync("s1")
    lines = said(*(message(text(f"Line {n}")) for n in range(MAX_ARRIVED + 5)))
    await bus.publish_many([*said(*create_task(1, "One", "x")), *lines], "s1")

    assert shown(await tracking.sync("s1")) == shown(await full_replay(bus))
