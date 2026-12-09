"""Event bus: events are persisted, then fanned out to live subscribers.

Ephemeral events (such as token-level text deltas) are fanned out without being stored.
Streaming text deltas wait a few milliseconds and go out joined (B177.8.2); anything else
sends what waits first, so every subscriber still sees events in the order they happened.
"""

import asyncio
import json
import sqlite3
from collections import deque
from collections.abc import AsyncGenerator, Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime

from pydantic import JsonValue

from nestd.clock import Clock
from nestd.events.deltas import is_delta, merged
from nestd.events.models import Event
from nestd.storage.db import Database

DEFAULT_QUEUE_SIZE = 1000
# A subscriber's backlog is read this many events at a time (IMP-13).
DEFAULT_BACKLOG_PAGE = 500
# `publish_many` stores this many events per transaction, then fans them out, so live
# subscribers can keep up between batches (I-K).
DEFAULT_BATCH_SIZE = 200
# How long a streaming text delta waits for the next ones, so a socket sends a screen
# refresh's worth of text at once instead of a frame per token (B177.8.2).
DEFAULT_DELTA_WINDOW = 0.02
_INSERT = "INSERT INTO events (type, ts, session_id, payload) VALUES (?, ?, ?, ?) RETURNING id"
_SESSION_EVENTS = (
    "SELECT id, type, ts, session_id, payload FROM events"
    " WHERE session_id = ? AND id > ? AND (? IS NULL OR id < ?) ORDER BY id LIMIT ?"
)
_SESSION_EVENTS_DESC = _SESSION_EVENTS.replace("ORDER BY id", "ORDER BY id DESC")
_NEWEST = "SELECT MAX(id) FROM events WHERE type = ? AND session_id = ?"
_NEWEST_WHERE = (
    "SELECT id FROM events WHERE type = ? AND session_id = ? AND {} ORDER BY id DESC LIMIT 1"
)
# What a chat that opens on its newest page needs however old it is (B177.8.2): what its
# computer holds, its last message (the background bar's exchange), its last typed one
# (Up recalls it) and where the running turn started (the turn's timer).
_ANCHORS = "SELECT " + ", ".join(
    f"({query})"
    for query in (
        _NEWEST,
        _NEWEST,
        _NEWEST_WHERE.format("json_extract(payload, '$.origin') IS NULL"),
        _NEWEST_WHERE.format("json_extract(payload, '$.turn_start') = 1"),
    )
)
_ANCHOR_TYPES = (
    "computer.state",
    "session.user_message",
    "session.user_message",
    "session.state",
)


class SubscriptionOverflowError(Exception):
    """A subscriber fell too far behind; it should reconnect with `after` set."""


type EventFilter = Callable[[Event], bool]
# A chat's streaming text so far, as deltas that replace a client's own (B177.8.2).
type CatchUp = Callable[[str], list[Event]]


@dataclass(eq=False)
class Subscription:
    """A subscriber's place on the bus: what it wants, and what waits for it."""

    accepts: EventFilter | None
    catch_up: CatchUp | None = None
    items: deque[Event] = field(default_factory=deque[Event])
    ready: asyncio.Event = field(default_factory=asyncio.Event)
    # Fell too far behind: it gets what it has, then must reconnect.
    overflowed: bool = False
    # Chats whose streaming text was left out to make room; they get it whole next.
    behind: set[str] = field(default_factory=set[str])

    def wants(self, event: Event) -> bool:
        return self.accepts is None or self.accepts(event)

    def put(self, event: Event) -> None:
        self.items.append(event)
        self.ready.set()

    async def get(self) -> Event | None:
        """The next event, or None once it overflowed and everything before was taken."""
        while not self.items:
            if self.overflowed:
                return None
            self.ready.clear()
            await self.ready.wait()
        return self.items.popleft()


class EventBus:
    def __init__(
        self,
        db: Database,
        clock: Clock,
        queue_size: int = DEFAULT_QUEUE_SIZE,
        backlog_page: int = DEFAULT_BACKLOG_PAGE,
        batch_size: int = DEFAULT_BATCH_SIZE,
        delta_window: float = DEFAULT_DELTA_WINDOW,
    ) -> None:
        self._db = db
        self._clock = clock
        self._queue_size = queue_size
        self._backlog_page = backlog_page
        self._batch_size = batch_size
        self._delta_window = delta_window
        self._subscribers: set[Subscription] = set()
        # Deltas waiting out the window, oldest first, and the timer that sends them.
        self._waiting: list[Event] = []
        self._send_timer: asyncio.TimerHandle | None = None
        # Serializes insert plus fan-out so subscribers see events in id order.
        self._publish_lock = asyncio.Lock()

    def now(self) -> datetime:
        return self._clock.now()

    @property
    def subscriber_count(self) -> int:
        return len(self._subscribers)

    async def publish(
        self, event_type: str, payload: Mapping[str, JsonValue], session_id: str | None = None
    ) -> Event:
        # The database finishes a write even if this caller is cancelled meanwhile, so the
        # event is fanned out too: live subscribers see everything stored, in order.
        return await asyncio.shield(self._publish(event_type, payload, session_id))

    async def _publish(
        self, event_type: str, payload: Mapping[str, JsonValue], session_id: str | None
    ) -> Event:
        async with self._publish_lock:
            ts = self._clock.now()
            rows = await self._db.fetch_all(
                _INSERT, (event_type, ts.isoformat(), session_id, json.dumps(payload))
            )
            event = Event(
                id=rows[0]["id"],
                type=event_type,
                ts=ts,
                session_id=session_id,
                payload=dict(payload),
            )
            self._fan_out([event])
        return event

    async def publish_many(
        self, events: Sequence[tuple[str, Mapping[str, JsonValue]]], session_id: str | None
    ) -> list[Event]:
        """Publish `events` in order, a batch per transaction; nothing published meanwhile
        lands between them (I-K). Cancelling the caller stops nothing already started.
        """
        return await asyncio.shield(self._publish_many(events, session_id))

    async def _publish_many(
        self, events: Sequence[tuple[str, Mapping[str, JsonValue]]], session_id: str | None
    ) -> list[Event]:
        published: list[Event] = []
        async with self._publish_lock:
            for start in range(0, len(events), self._batch_size):
                batch = events[start : start + self._batch_size]
                published += await self._store_and_deliver(batch, session_id)
        return published

    async def _store_and_deliver(
        self, events: Sequence[tuple[str, Mapping[str, JsonValue]]], session_id: str | None
    ) -> list[Event]:
        """Store `events` in one transaction, then fan them out."""
        ts = self._clock.now()
        stored: list[Event] = []
        async with self._db.transaction() as tx:
            for event_type, payload in events:
                rows = await tx.fetch_all(
                    _INSERT, (event_type, ts.isoformat(), session_id, json.dumps(payload))
                )
                stored.append(
                    Event(
                        id=rows[0]["id"],
                        type=event_type,
                        ts=ts,
                        session_id=session_id,
                        payload=dict(payload),
                    )
                )
        self._fan_out(stored)
        return stored

    def _fan_out(self, events: list[Event]) -> None:
        self.send_waiting()
        self._send(events)

    def _send(self, events: list[Event]) -> None:
        for event in events:
            for subscriber in list(self._subscribers):
                self._deliver(subscriber, event)
        # After the whole batch: what a chat streamed so far is then all that was sent.
        for subscriber in list(self._subscribers):
            if subscriber.behind:
                _catch_up(subscriber)

    def send_waiting(self) -> None:
        """Sends the deltas waiting out their window now, joined."""
        if self._send_timer is not None:
            self._send_timer.cancel()
            self._send_timer = None
        if self._waiting:
            waiting, self._waiting = self._waiting, []
            self._send(merged(waiting))

    async def publish_ephemeral(
        self, event_type: str, payload: Mapping[str, JsonValue], session_id: str | None = None
    ) -> Event:
        """Fan out at once, without waiting for a stored event being written (B177.0.2).

        It needs no lock: fanning out never awaits, and a publisher that awaited its own
        stored event before still has it delivered first.
        """
        event = Event(
            id=None,
            type=event_type,
            ts=self._clock.now(),
            session_id=session_id,
            payload=dict(payload),
        )
        if self._delta_window > 0 and is_delta(event):
            self._waiting.append(event)
            if self._send_timer is None:
                loop = asyncio.get_running_loop()
                self._send_timer = loop.call_later(self._delta_window, self.send_waiting)
        else:
            self._fan_out([event])
        return event

    async def last_id(self) -> int:
        """The id of the newest stored event, 0 if there is none."""
        rows = await self._db.fetch_all("SELECT COALESCE(MAX(id), 0) AS id FROM events")
        return rows[0]["id"]

    async def latest_id(self, session_id: str, event_type: str) -> int | None:
        """The id of the session's newest stored event of `event_type`, if any."""
        rows = await self._db.fetch_all(
            "SELECT MAX(id) AS id FROM events WHERE session_id = ? AND type = ?",
            (session_id, event_type),
        )
        return rows[0]["id"]

    async def anchors(self, session_id: str) -> set[int]:
        """The ids of the session's events a newest page keeps however old (`_ANCHORS`)."""
        params = [value for kind in _ANCHOR_TYPES for value in (kind, session_id)]
        rows = await self._db.fetch_all(_ANCHORS, tuple(params))
        return {value for value in tuple(rows[0]) if isinstance(value, int)}

    async def events_by_id(self, session_id: str, ids: Sequence[int]) -> list[Event]:
        """The session's stored events with these ids, oldest first."""
        rows = await self._db.fetch_all(
            "SELECT id, type, ts, session_id, payload FROM events"
            " WHERE session_id = ? AND id IN (SELECT value FROM json_each(?)) ORDER BY id",
            (session_id, json.dumps(list(ids))),
        )
        return [_from_row(row) for row in rows]

    async def session_events(
        self,
        session_id: str,
        after_id: int = 0,
        before_id: int | None = None,
        limit: int | None = None,
    ) -> list[Event]:
        """One session's persisted events with after_id < id < before_id, oldest first.

        With a limit, the events nearest `before_id` when it is set, else nearest `after_id`.
        """
        newest_first = before_id is not None and limit is not None
        rows = await self._db.fetch_all(
            _SESSION_EVENTS_DESC if newest_first else _SESSION_EVENTS,
            (session_id, after_id, before_id, before_id, -1 if limit is None else limit),
        )
        events = [_from_row(row) for row in rows]
        return events[::-1] if newest_first else events

    async def latest_of_each_session(self, event_type: str) -> list[Event]:
        """The newest stored event of `event_type` of each session that has one."""
        rows = await self._db.fetch_all(
            "SELECT id, type, ts, session_id, payload FROM events WHERE id IN"
            " (SELECT MAX(id) FROM events WHERE type = ? AND session_id IS NOT NULL"
            " GROUP BY session_id) ORDER BY id",
            (event_type,),
        )
        return [_from_row(row) for row in rows]

    async def subscribe(
        self,
        after_id: int | None = None,
        accepts: EventFilter | None = None,
        joined: Callable[[Subscription], None] | None = None,
        catch_up: CatchUp | None = None,
    ) -> AsyncGenerator[Event]:
        """Yield persisted events with id > after_id (none if None), then live events.

        Only events `accepts` takes are queued, so the ones left out never fill the queue.
        `joined` receives the subscription once it is on the bus. A subscriber too slow
        for its streaming text gets each such chat's text so far from `catch_up` instead.
        """
        subscriber = Subscription(accepts, catch_up)
        # Register before reading the backlog so nothing published in between is missed;
        # anything seen twice is dropped by the id check below.
        self._subscribers.add(subscriber)
        if joined is not None:
            joined(subscriber)
        try:
            last_id = after_id or 0
            if after_id is not None:
                while True:
                    rows = await self._backlog(last_id)
                    for row in rows:
                        event = _from_row(row)
                        if subscriber.wants(event):
                            yield event
                        last_id = row["id"]
                    if len(rows) < self._backlog_page:
                        break
            while True:
                event = await subscriber.get()
                if event is None:
                    msg = "subscriber fell behind; reconnect with after set to the last event id"
                    raise SubscriptionOverflowError(msg)
                if event.id is None:
                    yield event
                elif event.id > last_id:
                    yield event
                    last_id = event.id
        finally:
            self._subscribers.discard(subscriber)

    def _deliver(self, subscriber: Subscription, event: Event) -> None:
        if not subscriber.wants(event):
            return
        if len(subscriber.items) >= self._queue_size:
            subscriber.behind |= _make_room(subscriber.items, self._queue_size)
        if len(subscriber.items) >= self._queue_size:
            self._subscribers.discard(subscriber)
            subscriber.overflowed = True
            subscriber.ready.set()
        else:
            subscriber.put(event)

    async def _backlog(self, after_id: int) -> list[sqlite3.Row]:
        """The next page of stored events after `after_id`."""
        return await self._db.fetch_all(
            "SELECT id, type, ts, session_id, payload FROM events WHERE id > ? ORDER BY id LIMIT ?",
            (after_id, self._backlog_page),
        )


def _make_room(items: deque[Event], size: int) -> set[str]:
    """A slow subscriber's queue made shorter before it is dropped (B177.8.2): its deltas
    joined first, then left out, so only a backlog of events that matter closes its
    socket. Returns the chats whose deltas were left out."""
    kept = merged(items)
    left_out: set[str] = set()
    if len(kept) >= size:
        left_out = {e.session_id for e in kept if is_delta(e) and e.session_id is not None}
        kept = [event for event in kept if not is_delta(event)]
    items.clear()
    items.extend(kept)
    return left_out


def _catch_up(subscriber: Subscription) -> None:
    """Gives a subscriber whose deltas were left out each such chat's text so far, after
    everything queued, so its streaming text is whole again."""
    behind, subscriber.behind = subscriber.behind, set()
    if subscriber.catch_up is None:
        return
    for session_id in sorted(behind):
        for event in subscriber.catch_up(session_id):
            if subscriber.wants(event):
                subscriber.put(event)


def _from_row(row: sqlite3.Row) -> Event:
    return Event(
        id=row["id"],
        type=row["type"],
        ts=datetime.fromisoformat(row["ts"]),
        session_id=row["session_id"],
        payload=json.loads(row["payload"]),
    )
