import asyncio

import pytest
from pydantic import JsonValue

from nestd.events import types
from nestd.events.bus import EventBus
from nestd.events.models import Event
from nestd.providers.base import AgentTask
from nestd.storage.db import Database
from nestd.tracking.service import Tracking
from tests.async_support import until
from tests.fakes import FakeClock
from tests.tracking_fixture import create_task, message, start_agent_message, text, tool_use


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

    async def held(session_id: str, after_id: int = 0) -> list[Event]:
        if session_id == "slow":
            await release.wait()
        return await real(session_id, after_id)

    monkeypatch.setattr(bus, "session_events", held)
    slow = asyncio.create_task(tracking.sync("slow"))
    await asyncio.sleep(0)

    fast = await asyncio.wait_for(tracking.sync("fast"), timeout=2)
    release.set()

    assert fast.last_event_id == 2
    assert (await slow).last_event_id == 1
