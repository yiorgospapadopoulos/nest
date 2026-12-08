"""Websocket event stream: replay from `after`, then live events, as JSON text frames.

With `session_id`, as a Mac pane asks (B177.0.2), the ephemeral events of every other chat
are left out: their streaming text is most of a busy socket and the pane never shows it.
Stored events all still come, as they keep the pane's view of the other chats current.
"""

import asyncio
from collections.abc import Sequence
from contextlib import aclosing
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import APIRouter, Query, WebSocket

from nestd.api.cors import DESKTOP_ORIGINS, normalized_origin
from nestd.api.deps import NEST_SUBPROTOCOL, Context, authenticated_device
from nestd.events import types
from nestd.events.bus import EventBus, SubscriptionOverflowError
from nestd.events.models import Event

UNAUTHENTICATED_CLOSE_CODE = 4401
# A browser page from another origin; native clients send no Origin and are not affected.
FORBIDDEN_ORIGIN_CLOSE_CODE = 4403
# RFC 6455 "Try Again Later": the client should reconnect with `after`.
OVERFLOW_CLOSE_CODE = 1013

router = APIRouter()


@router.websocket("/api/events")
async def events(
    websocket: WebSocket,
    ctx: Context,
    after: Annotated[int | None, Query(ge=0)] = None,
    session_id: Annotated[str | None, Query(min_length=1, max_length=128)] = None,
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
    # Whichever finishes first (stream ended or client gone) cancels the other.
    async with asyncio.TaskGroup() as group:
        stream = group.create_task(_forward(websocket, ctx.bus, after, device.id, session_id))
        disconnect = group.create_task(_wait_for_disconnect(websocket))
        stream.add_done_callback(lambda _: disconnect.cancel())
        disconnect.add_done_callback(lambda _: stream.cancel())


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


def _wanted(event: Event, session_id: str | None) -> bool:
    return session_id is None or event.id is not None or event.session_id in (None, session_id)


async def _forward(
    websocket: WebSocket, bus: EventBus, after: int | None, device_id: str, session_id: str | None
) -> None:
    async with aclosing(bus.subscribe(after)) as subscription:
        try:
            while True:
                event = await anext(subscription)
                if not _wanted(event, session_id):
                    continue
                # The socket was authenticated when it opened; a revoked device stops at
                # once instead of when it next reconnects (D051).
                if event.type == types.DEVICE_REVOKED and (
                    event.payload.get("device_id") == device_id
                ):
                    await websocket.close(UNAUTHENTICATED_CLOSE_CODE, "device revoked")
                    return
                await websocket.send_text(event.model_dump_json())
        except SubscriptionOverflowError as error:
            await websocket.close(OVERFLOW_CLOSE_CODE, str(error))


async def _wait_for_disconnect(websocket: WebSocket) -> None:
    # Incoming messages are ignored; this only notices when the client goes away.
    while (await websocket.receive())["type"] != "websocket.disconnect":
        pass
