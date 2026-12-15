import asyncio
import json
import sqlite3
from collections.abc import AsyncIterator, Sequence
from contextlib import aclosing
from datetime import timedelta

import pytest
from pydantic import JsonValue

from nestd.events import types
from nestd.events.bus import AFTER_EVERY_EVENT, EventBus, SubscriptionOverflowError
from nestd.events.models import Event, EventHead
from nestd.storage.db import Database, Params
from tests.fakes import FakeClock


async def take(events: AsyncIterator[Event], count: int) -> list[Event]:
    return [await anext(events) for _ in range(count)]


def test_event_type_names() -> None:
    assert types.DEVICE_REVOKED == "device.revoked"
    assert types.SESSION_CREATED == "session.created"
    assert types.SESSION_STATE == "session.state"
    assert types.SESSION_WORKSPACE == "session.workspace"
    assert types.SESSION_SETUP_FAILED == "session.setup_failed"
    assert types.SESSION_USER_MESSAGE == "session.user_message"
    assert types.SESSION_MESSAGE == "session.message"
    assert types.SESSION_DELTA == "session.delta"
    assert types.SESSION_THINKING == "session.thinking"
    assert types.SESSION_RESULT == "session.result"
    assert types.SESSION_NOTICE == "session.notice"
    assert types.REPO_ADDED == "repo.added"
    assert types.SESSION_TASKS == "session.tasks"
    assert types.SESSION_AGENTS == "session.agents"
    assert types.APPROVAL_CREATED == "approval.created"
    assert types.APPROVAL_RESOLVED == "approval.resolved"
    assert types.GIT_COMMITTED == "git.committed"
    assert types.GIT_PUSHED == "git.pushed"
    assert types.GIT_FAILED == "git.failed"
    assert types.PR_OPENED == "pr.opened"
    assert types.NOTIFY == "notify"
    assert types.USAGE_UPDATED == "usage.updated"
    assert types.PIXIE_REPORT == "pixie.report"
    assert types.PIXIE_REPORT_READ == "pixie.report_read"
    assert types.HABIT_UPDATED == "habit.updated"
    assert types.HABIT_DELETED == "habit.deleted"
    assert types.HABIT_RUN_UPDATED == "habit.run_updated"


async def test_publish_persists_and_returns_the_event(db: Database, clock: FakeClock) -> None:
    bus = EventBus(db, clock)

    first = await bus.publish("a.b", {"n": 1, "nested": {"list": [1, "x", None]}}, "s1")
    clock.advance(timedelta(seconds=1))
    second = await bus.publish("c.d", {})

    assert first.id is not None
    assert second.id is not None
    assert first.id < second.id
    assert first.type == "a.b"
    assert first.ts == clock.current - timedelta(seconds=1)
    assert first.session_id == "s1"
    assert first.payload == {"n": 1, "nested": {"list": [1, "x", None]}}
    assert second.session_id is None
    async with aclosing(bus.subscribe(after_id=0)) as events:
        assert await take(events, 2) == [first, second]


async def test_replay_starts_after_the_given_id(db: Database, clock: FakeClock) -> None:
    bus = EventBus(db, clock)
    published = [await bus.publish("e", {"i": i}) for i in range(3)]

    async with aclosing(bus.subscribe(after_id=published[0].id or 0)) as events:
        assert await take(events, 2) == published[1:]


async def test_a_long_backlog_is_read_in_pages(
    db: Database, clock: FakeClock, monkeypatch: pytest.MonkeyPatch
) -> None:
    """IMP-13: a client far behind does not make the daemon load every event at once."""
    bus = EventBus(db, clock, backlog_page=2)
    published = [await bus.publish("e", {"i": i}) for i in range(5)]
    reads: list[int] = []
    fetch_all = db.fetch_all

    async def counting(sql: str, params: Params = ()) -> list[sqlite3.Row]:
        rows = await fetch_all(sql, params)
        reads.append(len(rows))
        return rows

    monkeypatch.setattr(db, "fetch_all", counting)

    async with aclosing(bus.subscribe(after_id=0)) as events:
        assert await take(events, 5) == published
        live = await bus.publish("live", {})
        assert await anext(events) == live

    assert reads[:3] == [2, 2, 1]


async def test_publish_many_stores_a_batch_together_and_in_order(
    db: Database, clock: FakeClock
) -> None:
    """I-K: an adopted chat's history goes in a few transactions, not one per event, and
    nothing published meanwhile lands between its events.
    """
    bus = EventBus(db, clock, batch_size=2)
    batch: list[tuple[str, dict[str, JsonValue]]] = [("h", {"i": i}) for i in range(5)]

    async with aclosing(bus.subscribe()) as events:
        pending = asyncio.ensure_future(take(events, 6))
        await asyncio.sleep(0)
        many = asyncio.ensure_future(bus.publish_many(batch, "s1"))
        await asyncio.sleep(0)
        other = await bus.publish("other", {})
        stored = await many
        received = await pending

    assert [e.payload for e in stored] == [{"i": i} for i in range(5)]
    assert [e.id for e in stored] == list(range(1, 6))
    assert {e.session_id for e in stored} == {"s1"}
    assert other.id == 6
    assert received == [*stored, other]
    assert await bus.session_events("s1") == stored
    assert await bus.publish_many([], "s1") == []


async def test_without_after_only_live_events_are_streamed(db: Database, clock: FakeClock) -> None:
    bus = EventBus(db, clock)
    await bus.publish("old", {})

    async with aclosing(bus.subscribe()) as events:
        pending = asyncio.ensure_future(anext(events))
        await asyncio.sleep(0)
        live = await bus.publish("new", {})
        assert await pending == live


async def test_replay_then_live_without_gaps(db: Database, clock: FakeClock) -> None:
    bus = EventBus(db, clock)
    before = await bus.publish("before", {})

    async with aclosing(bus.subscribe(after_id=0)) as events:
        first = await anext(events)
        during = await bus.publish("during", {})
        after = await bus.publish("after", {})
        rest = await take(events, 2)

    assert [first, *rest] == [before, during, after]


async def test_event_in_backlog_and_live_queue_is_delivered_once(
    db: Database, clock: FakeClock
) -> None:
    bus = EventBus(db, clock)
    events = bus.subscribe(after_id=0)
    async with aclosing(events):
        # The publish is mid-insert when the subscriber registers, so the event reaches
        # both the live queue and the backlog query.
        publishing = asyncio.ensure_future(bus.publish("racing", {}))
        await asyncio.sleep(0)
        first_step = asyncio.ensure_future(anext(events))
        racing = await publishing
        assert await first_step == racing
        later = await bus.publish("later", {})
        assert await anext(events) == later


async def test_slow_subscriber_overflows_and_is_dropped(db: Database, clock: FakeClock) -> None:
    bus = EventBus(db, clock, queue_size=2)
    events = bus.subscribe()
    async with aclosing(events):
        pending = asyncio.ensure_future(anext(events))
        await asyncio.sleep(0)
        first = await bus.publish("1", {})
        assert await pending == first
        await bus.publish("2", {})
        await bus.publish("3", {})
        await bus.publish("4", {})
        assert bus.subscriber_count == 0
        assert [event.type for event in await take(events, 2)] == ["2", "3"]
        with pytest.raises(SubscriptionOverflowError, match="reconnect"):
            await anext(events)


async def test_closing_a_subscription_unregisters_it(db: Database, clock: FakeClock) -> None:
    bus = EventBus(db, clock)
    await bus.publish("x", {})
    async with aclosing(bus.subscribe(after_id=0)) as events:
        await anext(events)
        assert bus.subscriber_count == 1

    assert bus.subscriber_count == 0


async def test_ephemeral_events_reach_live_subscribers_without_being_stored(
    db: Database, clock: FakeClock
) -> None:
    bus = EventBus(db, clock)
    persisted = await bus.publish("kept", {})

    async with aclosing(bus.subscribe(after_id=persisted.id)) as events:
        pending = asyncio.ensure_future(anext(events))
        await asyncio.sleep(0)
        delta = await bus.publish_ephemeral("session.delta", {"text": "hi"}, "s1")
        assert await pending == delta
        second = await bus.publish_ephemeral("session.delta", {"text": "again"}, "s1")
        assert await anext(events) == second

    assert delta.id is None
    assert delta.ts == clock.current
    assert delta.session_id == "s1"
    assert delta.payload == {"text": "hi"}
    rows = await db.fetch_all("SELECT type FROM events")
    assert [row["type"] for row in rows] == ["kept"]
    async with aclosing(bus.subscribe(after_id=0)) as replay:
        assert await anext(replay) == persisted
        later = await bus.publish("later", {})
        assert await anext(replay) == later


async def test_ephemeral_events_do_not_wait_for_a_stored_event_being_written(
    db: Database, clock: FakeClock
) -> None:
    bus = EventBus(db, clock)
    async with aclosing(bus.subscribe()) as events:
        receiving = asyncio.ensure_future(anext(events))
        await asyncio.sleep(0)
        # Hold the write connection so the stored event's insert waits on the disk.
        async with db.transaction():
            storing = asyncio.ensure_future(bus.publish("stored", {}, "s1"))
            await asyncio.sleep(0.01)
            delta = await asyncio.wait_for(bus.publish_ephemeral("session.delta", {}, "s1"), 1)
            assert await asyncio.wait_for(receiving, 1) == delta
            assert not storing.done()
        stored = await storing
        assert await anext(events) == stored


async def test_session_events_returns_one_sessions_persisted_events(
    db: Database, clock: FakeClock
) -> None:
    bus = EventBus(db, clock)
    first = await bus.publish("a", {"n": 1}, "s1")
    await bus.publish("b", {}, "s2")
    await bus.publish("c", {})
    second = await bus.publish("d", {"n": 2}, "s1")

    assert await bus.session_events("s1") == [first, second]
    assert await bus.session_events("s1", after_id=first.id or 0) == [second]
    assert await bus.session_events("missing") == []


async def test_last_id_is_the_newest_stored_event(db: Database, clock: FakeClock) -> None:
    bus = EventBus(db, clock)
    assert await bus.last_id() == 0

    await bus.publish("one", {})
    stored = await bus.publish("two", {})
    await bus.publish_ephemeral("live", {})

    assert await bus.last_id() == stored.id


async def test_an_event_stored_while_its_publisher_is_cancelled_is_still_delivered(
    db: Database, clock: FakeClock, monkeypatch: pytest.MonkeyPatch
) -> None:
    """PL-03: the database finishes a write on its own thread even when the coroutine that
    asked for it is cancelled (a session's task stopped right then); live subscribers must
    see what is stored, in order.
    """
    bus = EventBus(db, clock)
    real_fetch_all = db.fetch_all
    writing = asyncio.Event()

    async def slow_fetch_all(sql: str, params: Sequence[object] = ()) -> list[sqlite3.Row]:
        running = asyncio.ensure_future(real_fetch_all(sql, params))
        writing.set()
        await asyncio.sleep(0.05)
        return await running

    async with aclosing(bus.subscribe()) as events:
        receiving = asyncio.ensure_future(take(events, 2))
        await asyncio.sleep(0)
        monkeypatch.setattr(db, "fetch_all", slow_fetch_all)
        publishing = asyncio.ensure_future(bus.publish("session.user_message", {}, "s1"))
        await writing.wait()
        publishing.cancel()
        await asyncio.gather(publishing, return_exceptions=True)
        monkeypatch.setattr(db, "fetch_all", real_fetch_all)
        await bus.publish("session.state", {}, "s1")
        received = await asyncio.wait_for(receiving, 5)

    stored = [event.type for event in await bus.session_events("s1")]
    assert stored == ["session.user_message", "session.state"]
    assert [event.type for event in received] == stored


async def test_latest_id_of_one_type_in_one_session(db: Database, clock: FakeClock) -> None:
    bus = EventBus(db, clock)
    await bus.publish("session.user_message", {}, "s1")
    newest = await bus.publish("session.user_message", {}, "s1")
    await bus.publish("session.message", {}, "s1")
    await bus.publish("session.user_message", {}, "s2")

    assert await bus.latest_id("s1", "session.user_message") == newest.id
    assert await bus.latest_id("s3", "session.user_message") is None


def test_the_pixie_card_event_name() -> None:
    assert types.PIXIE_CARD == "pixie.card"


async def test_quick_deltas_arrive_joined_and_before_what_follows(
    db: Database, clock: FakeClock
) -> None:
    """B177.8.2: a burst of tokens is one event per chat and kind, still in order."""
    bus = EventBus(db, clock, delta_window=60.0)
    async with aclosing(bus.subscribe()) as events:
        start = asyncio.ensure_future(anext(events))
        await asyncio.sleep(0)
        for text in ("Hel", "lo"):
            await bus.publish_ephemeral(types.SESSION_DELTA, {"text": text}, "a")
        await bus.publish_ephemeral(types.SESSION_DELTA, {"text": "other"}, "b")
        await bus.publish_ephemeral(
            types.SESSION_THINKING_DELTA, {"text": "hm", "parent_tool_use_id": None}, "a"
        )
        await bus.publish_ephemeral(types.SESSION_DELTA, {"text": "!"}, "a")
        # Anything else sends what waits first, so the long window never holds it back.
        message = await bus.publish(types.SESSION_MESSAGE, {"blocks": []}, "a")
        received = [await start, *await take(events, 4)]

    assert [(e.type, e.session_id, e.payload.get("text")) for e in received] == [
        (types.SESSION_DELTA, "a", "Hello"),
        (types.SESSION_DELTA, "b", "other"),
        (types.SESSION_THINKING_DELTA, "a", "hm"),
        (types.SESSION_DELTA, "a", "!"),
        (types.SESSION_MESSAGE, "a", None),
    ]
    assert received[-1] == message


async def test_waiting_deltas_go_out_once_their_window_passes(
    db: Database, clock: FakeClock
) -> None:
    bus = EventBus(db, clock, delta_window=0.001)
    async with aclosing(bus.subscribe()) as events:
        start = asyncio.ensure_future(anext(events))
        await asyncio.sleep(0)
        await bus.publish_ephemeral(types.SESSION_DELTA, {"text": "x"}, "a")
        delta = await asyncio.wait_for(start, 5)

    assert delta.payload == {"text": "x"}


async def test_every_subscriber_gets_one_event_serialized_once(
    db: Database, clock: FakeClock
) -> None:
    bus = EventBus(db, clock)
    streams = [bus.subscribe() for _ in range(3)]
    waiting = [asyncio.ensure_future(anext(s)) for s in streams]
    await asyncio.sleep(0)
    published = await bus.publish("a.b", {"n": 1})
    received = [await w for w in waiting]
    for stream in streams:
        await stream.aclose()

    assert all(event is published for event in received)
    assert published.wire_json == published.model_dump_json()
    assert "wire_json" in published.__dict__  # made once, then reused by every socket


async def test_a_slow_subscriber_has_its_deltas_joined_instead_of_being_dropped(
    db: Database, clock: FakeClock
) -> None:
    bus = EventBus(db, clock, queue_size=4, delta_window=0)
    async with aclosing(bus.subscribe()) as events:
        start = asyncio.ensure_future(anext(events))
        await asyncio.sleep(0)
        first = await bus.publish("first", {})
        assert await start == first
        for n in range(50):
            await bus.publish_ephemeral(types.SESSION_DELTA, {"text": str(n % 10)}, "a")
        stored = await bus.publish(types.SESSION_MESSAGE, {"blocks": []}, "a")
        received: list[Event] = []
        while not received or received[-1] != stored:
            received.append(await anext(events))

    *deltas, last = received
    assert len(deltas) <= 4
    assert "".join(str(d.payload["text"]) for d in deltas) == "0123456789" * 5
    assert last == stored
    assert bus.subscriber_count == 0  # closed by the test, not dropped


async def test_a_slow_subscriber_that_missed_text_gets_it_whole_after(
    db: Database, clock: FakeClock
) -> None:
    """B177.8.2: deltas left out to make room never leave a hole in the streamed text."""
    bus = EventBus(db, clock, queue_size=10, delta_window=0)
    so_far = ""

    def catch_up(session_id: str) -> list[Event]:
        payload: dict[str, JsonValue] = {"text": so_far, "replace": True}
        return [
            Event(
                id=None,
                type=types.SESSION_DELTA,
                ts=clock.now(),
                session_id=session_id,
                payload=payload,
            )
        ]

    async with aclosing(bus.subscribe(catch_up=catch_up)) as events:
        start = asyncio.ensure_future(anext(events))
        await asyncio.sleep(0)
        await bus.publish("first", {})
        await start
        for n in range(6):
            so_far += str(n)
            await bus.publish_ephemeral(types.SESSION_DELTA, {"text": str(n)}, "a")
            await bus.publish(types.SESSION_NOTICE, {}, "a")
        last = await bus.publish("last", {})
        received: list[Event] = []
        while not received or received[-1] != last:
            received.append(await anext(events))

    shown = ""
    for event in received:
        if event.type == types.SESSION_DELTA:
            text = str(event.payload["text"])
            shown = text if event.payload.get("replace") is True else shown + text
    assert shown == "012345"
    assert any(e.payload.get("replace") is True for e in received)


async def test_a_slow_subscriber_full_of_stored_events_still_overflows(
    db: Database, clock: FakeClock
) -> None:
    bus = EventBus(db, clock, queue_size=3, delta_window=0)
    async with aclosing(bus.subscribe()) as events:
        start = asyncio.ensure_future(anext(events))
        await asyncio.sleep(0)
        await bus.publish("first", {})
        await start
        for _ in range(5):
            await bus.publish(types.SESSION_STATE, {}, "a")
        with pytest.raises(SubscriptionOverflowError):
            await take(events, 4)


async def test_events_a_subscriber_does_not_accept_never_fill_its_queue(
    db: Database, clock: FakeClock
) -> None:
    bus = EventBus(db, clock, queue_size=2, delta_window=0)
    stored_before = await bus.publish("skipped.stored", {})
    wanted = await bus.publish("wanted", {})

    def accepts(event: EventHead) -> bool:
        return event.type == "wanted"

    async with aclosing(bus.subscribe(0, accepts)) as events:
        assert await anext(events) == wanted
        waiting = asyncio.ensure_future(anext(events))
        await asyncio.sleep(0)
        for _ in range(10):
            await bus.publish_ephemeral("skipped", {})
        last = await bus.publish("wanted", {})
        assert await waiting == last
    assert stored_before.id is not None


async def test_side_chat_tokens_are_joined_too(db: Database, clock: FakeClock) -> None:
    bus = EventBus(db, clock, delta_window=60.0)
    async with aclosing(bus.subscribe()) as events:
        start = asyncio.ensure_future(anext(events))
        await asyncio.sleep(0)
        for text in ("Be", "cau", "se"):
            await bus.publish_ephemeral(types.SIDE_CHAT_DELTA, {"text": text}, "a")
        bus.send_waiting()
        delta = await start

    assert (delta.type, delta.payload) == (types.SIDE_CHAT_DELTA, {"text": "Because"})


AWKWARD: dict[str, JsonValue] = {
    "nothing": None,
    "text": 'quote " slash \\ newline \n accent \u00e9 emoji \U0001f9e1 "NaN"',
    "nested": {"list": [1, 2.5, True, None, {"a": []}]},
}


async def test_a_stored_event_goes_out_as_its_model_would_write_it(
    db: Database, clock: FakeClock
) -> None:
    """B177.8.14: the payload's stored text is passed on unread, also the spaced, escaped
    text stored before orjson."""
    bus = EventBus(db, clock)
    published = await bus.publish("a.b", AWKWARD, "s")
    for chat, text in (("s", json.dumps(AWKWARD)), (None, json.dumps({"n": 1}))):
        await db.execute(
            "INSERT INTO events (type, ts, session_id, payload) VALUES ('old', ?, ?, ?)",
            (clock.now().isoformat(), chat, text),
        )
    async with aclosing(bus.stream(0)) as stream:
        stored = [await anext(stream) for _ in range(3)]
    async with aclosing(bus.subscribe(0)) as stream:
        events = [await anext(stream) for _ in range(3)]

    assert events[0] == published
    assert published.wire_json == published.model_dump_json()
    assert stored[0].wire_json == published.model_dump_json()
    for raw, event in zip(stored, events, strict=True):
        assert json.loads(raw.wire_json) == json.loads(event.model_dump_json())


@pytest.mark.parametrize("text", ['{"n": NaN}', '{"n": -Infinity}'])
async def test_a_number_no_client_can_read_is_sent_as_null(
    db: Database, clock: FakeClock, text: str
) -> None:
    await db.execute(
        "INSERT INTO events (type, ts, session_id, payload) VALUES ('old', ?, 's', ?)",
        (clock.now().isoformat(), text),
    )
    (stored,) = await EventBus(db, clock).session_stored("s")

    assert json.loads(stored.wire_json)["payload"] == {"n": None}


async def test_half_an_emoji_is_stored_and_sent(db: Database, clock: FakeClock) -> None:
    """A command's output cut inside a character must not fail the turn."""
    bus = EventBus(db, clock)
    event = await bus.publish("a.b", {"text": "cut \ud83e"}, "s")

    (stored,) = await bus.session_stored("s")
    assert event.wire_json == stored.wire_json
    assert stored.payload == {"text": "cut \ud83e"}
    assert stored.wire_json.encode()


async def test_half_an_emoji_beside_the_word_nan_is_sent(db: Database, clock: FakeClock) -> None:
    """One such message must not keep its whole chat from loading."""
    bus = EventBus(db, clock)
    await bus.publish("a.b", {"text": "isNaN(x) \ud83e"}, "s")

    (stored,) = await bus.session_stored("s")
    assert json.loads(stored.wire_json)["payload"] == {"text": "isNaN(x) \ud83e"}


async def test_session_events_of_some_types(db: Database, clock: FakeClock) -> None:
    bus = EventBus(db, clock)
    published = [await bus.publish(kind, {}, "s") for kind in ("a", "b", "a", "c", "a")]

    assert await bus.session_events("s", types=("a", "c")) == [published[i] for i in (0, 2, 3, 4)]
    newest = await bus.session_events("s", before_id=AFTER_EVERY_EVENT, limit=2, types=("a",))
    assert newest == [published[2], published[4]]
