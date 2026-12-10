"""Websocket event stream: replay from `after`, then live events, as JSON text frames.

With `session_id`, as a Mac pane asks (B177.0.2), the ephemeral events of every other chat
are left out: their streaming text is most of a busy socket and the pane never shows it.
Stored events all still come, as they keep the pane's view of the other chats current.

`exclude` leaves out events of the types it names, stored ones too (B177.8.2). A client that
sends `{"subscribe": [session ids]}` gets streaming text only of those chats from then on,
starting with each newly named chat's text so far: its reply, thinking and subagents' text,
as deltas with `replace`, and its side chat whole while that answers. A socket too slow for
the streaming text gets the same instead.
"""

import asyncio
import json
from collections.abc import Callable, Sequence
from contextlib import aclosing
from dataclasses import dataclass, field
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import APIRouter, Query, WebSocket
from pydantic import BaseModel, JsonValue

from nestd.api.cors import DESKTOP_ORIGINS, normalized_origin
from nestd.api.deps import NEST_SUBPROTOCOL, Context, RequireDevice, authenticated_device
from nestd.events import types
from nestd.events.bus import CatchUp, EventBus, Subscription, SubscriptionOverflowError
from nestd.events.deltas import DELTA_TYPES
from nestd.events.models import Event, EventHead

UNAUTHENTICATED_CLOSE_CODE = 4401
# A browser page from another origin; native clients send no Origin and are not affected.
FORBIDDEN_ORIGIN_CLOSE_CODE = 4403
# RFC 6455 "Try Again Later": the client should reconnect with `after`.
OVERFLOW_CLOSE_CODE = 1013
# Far more chats than any screen shows at once; a longer list is cut.
MAX_SUBSCRIBED = 100
_MAX_ID = 128

# What a chat streams now, as events that replace what a client has of it.
type Streamed = Callable[[str], list[tuple[str, dict[str, JsonValue]]]]

router = APIRouter()


@dataclass(eq=False)
class EventChoice:
    """What one socket wants, changed by its client's `subscribe` messages."""

    session_id: str | None = None
    exclude: frozenset[str] = frozenset()
    # The chats whose streaming text it wants; None for all of them.
    streaming: frozenset[str] | None = None
    subscription: Subscription | None = field(default=None, repr=False)

    def __call__(self, event: EventHead) -> bool:
        # A revoked device must always hear of it.
        if event.type == types.DEVICE_REVOKED:
            return True
        if event.type in self.exclude:
            return False
        if event.id is not None or event.session_id is None:
            return True
        if self.session_id is not None and event.session_id != self.session_id:
            return False
        return (
            self.streaming is None
            or event.type not in DELTA_TYPES
            or event.session_id in self.streaming
        )


@router.websocket("/api/events")
async def events(
    websocket: WebSocket,
    ctx: Context,
    after: Annotated[int | None, Query(ge=0)] = None,
    session_id: Annotated[str | None, Query(min_length=1, max_length=_MAX_ID)] = None,
    exclude: Annotated[str | None, Query(max_length=2000)] = None,
) -> None:
    origin = websocket.headers.get("origin")
    allowed = origin_allowed(
        origin, websocket.headers.get("host"), ctx.settings.server.allowed_origins
    )
    device = await authenticated_device(websocket, ctx)
    # Accept first so the client sees the 44xx close code rather than a bare 403. A
    # browser that offered "nest" (the desktop app, B117) fails a socket that does not
    # pick it; the token it offered next to it is never echoed.
    offered = websocket.scope.get("subprotocols", [])
    await websocket.accept(NEST_SUBPROTOCOL if NEST_SUBPROTOCOL in offered else None)
    if not allowed:
        await websocket.close(FORBIDDEN_ORIGIN_CLOSE_CODE, "origin not allowed")
        return
    if device is None:
        await websocket.close(UNAUTHENTICATED_CLOSE_CODE, "not authenticated")
        return
    excluded = frozenset(t for t in (exclude or "").split(",") if t != "")
    choice = EventChoice(session_id=session_id, exclude=excluded)

    def streamed(session_id: str) -> list[tuple[str, dict[str, JsonValue]]]:
        return [*ctx.sessions.streamed(session_id), *ctx.side_chats.streamed(session_id)]

    # Whichever finishes first (stream ended or client gone) cancels the other.
    async with asyncio.TaskGroup() as group:
        stream = group.create_task(_forward(websocket, ctx.bus, streamed, after, device.id, choice))
        disconnect = group.create_task(_read_messages(websocket, choice, ctx.bus, streamed))
        stream.add_done_callback(lambda _: disconnect.cancel())
        disconnect.add_done_callback(lambda _: stream.cancel())


class LastEvent(BaseModel):
    id: int


@router.get("/api/events/last", dependencies=[RequireDevice])
async def last_event(ctx: Context) -> LastEvent:
    """The newest stored event's id (0 for none), read before a client loads its snapshot:
    its socket then starts `after` it, so nothing from the load on is missed (B177.8.2)."""
    return LastEvent(id=await ctx.bus.last_id())


def origin_allowed(origin: str | None, host: str | None, allowed: Sequence[str]) -> bool:
    """No Origin (a native client), the request's own host, the desktop app's page (B117)
    or an origin from settings."""
    if origin is None:
        return True
    normalized = normalized_origin(origin)
    if normalized in DESKTOP_ORIGINS or normalized in (
        normalized_origin(entry) for entry in allowed
    ):
        return True
    parts = urlsplit(normalized)
    return parts.scheme in ("http", "https") and host is not None and parts.netloc == host.lower()


async def _forward(
    websocket: WebSocket,
    bus: EventBus,
    streamed: Streamed,
    after: int | None,
    device_id: str,
    choice: EventChoice,
) -> None:
    def joined(subscription: Subscription) -> None:
        # A `subscribe` that came first switched nothing yet.
        choice.subscription = subscription
        if choice.streaming is not None:
            wanted, choice.streaming = choice.streaming, None
            _switch(choice, wanted, bus, streamed)

    catch_up = _so_far(bus, streamed)
    async with aclosing(bus.stream(after, choice, joined, catch_up)) as subscription:
        try:
            while True:
                event = await anext(subscription)
                # The socket was authenticated when it opened; a revoked device stops at
                # once instead of when it next reconnects (D051).
                if event.type == types.DEVICE_REVOKED and (
                    event.payload.get("device_id") == device_id
                ):
                    await websocket.close(UNAUTHENTICATED_CLOSE_CODE, "device revoked")
                    return
                await websocket.send_text(event.wire_json)
        except SubscriptionOverflowError as error:
            await websocket.close(OVERFLOW_CLOSE_CODE, str(error))


def subscribed(text: str) -> frozenset[str] | None:
    """The chats a client's `{"subscribe": [...]}` message names; None for any other."""
    try:
        message: JsonValue = json.loads(text)
    except (ValueError, RecursionError):
        return None
    ids = message.get("subscribe") if isinstance(message, dict) else None
    if not isinstance(ids, list):
        return None
    kept = [i for i in ids if isinstance(i, str) and 0 < len(i) <= _MAX_ID]
    return frozenset(kept[:MAX_SUBSCRIBED])


def _so_far(bus: EventBus, streamed: Streamed) -> CatchUp:
    """A chat's streaming text so far, as deltas that replace what a client has."""

    def events(session_id: str) -> list[Event]:
        return [
            Event(id=None, type=kind, ts=bus.now(), session_id=session_id, payload=payload)
            for kind, payload in streamed(session_id)
        ]

    return events


def _switch(choice: EventChoice, wanted: frozenset[str], bus: EventBus, streamed: Streamed) -> None:
    """Switches the socket to streaming `wanted`, each newly named chat first given its
    text so far. Nothing awaits in here, so no delta lands between the text read and the
    switch: one that waited out its window goes first, under the old choice."""
    subscription = choice.subscription
    if subscription is None:
        choice.streaming = wanted
        return
    bus.send_waiting()
    before = choice.streaming
    choice.streaming = wanted
    so_far = _so_far(bus, streamed)
    for session_id in sorted(wanted - (before or frozenset())):
        for event in so_far(session_id):
            if subscription.wants(event):
                subscription.put(event)


async def _read_messages(
    websocket: WebSocket, choice: EventChoice, bus: EventBus, streamed: Streamed
) -> None:
    """Follows the client's `subscribe` messages until it goes away."""
    while True:
        message = await websocket.receive()
        if message["type"] == "websocket.disconnect":
            return
        text = message.get("text")
        wanted = subscribed(text) if isinstance(text, str) else None
        if wanted is not None:
            _switch(choice, wanted, bus, streamed)
