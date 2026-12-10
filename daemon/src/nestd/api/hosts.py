"""Host header check (H-02): a web page on another name cannot reach the API by DNS
rebinding. Requests must name this Mac: 127.0.0.1, localhost, [::1] (the Mac app), any
*.ts.net name (the iPhone through `tailscale serve`, which keeps the tailnet name), or a
name from `[server] allowed_hosts`. Event sockets are checked too.
"""

import re
from collections.abc import Callable, Sequence

from starlette.datastructures import Headers
from starlette.responses import PlainTextResponse
from starlette.types import ASGIApp, Receive, Scope, Send

LOCAL_HOSTS = ("127.0.0.1", "localhost", "[::1]")
BUILT_IN_HOSTS = (*LOCAL_HOSTS, "*.ts.net")
_HOST = re.compile(r"(?P<name>\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::[0-9]+)?")
# Policy violation: a socket refused before it is accepted reaches the client as a 403.
REFUSED_SOCKET_CLOSE_CODE = 1008


class HostCheckMiddleware:
    def __init__(self, app: ASGIApp, allowed: Callable[[], Sequence[str]]) -> None:
        self._app = app
        # Read per request, so a reloaded settings file applies at once.
        self._allowed = allowed

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] in ("http", "websocket") and not host_allowed(
            Headers(scope=scope).get("host"), self._allowed()
        ):
            if scope["type"] == "websocket":
                await send({"type": "websocket.close", "code": REFUSED_SOCKET_CLOSE_CODE})
            else:
                await PlainTextResponse("Invalid host header", status_code=400)(
                    scope, receive, send
                )
            return
        await self._app(scope, receive, send)


def host_allowed(host: str | None, extra: Sequence[str]) -> bool:
    """Whether a Host header names this Mac; `extra` holds names or *.domain patterns."""
    name = _host_name(host or "")
    return bool(name) and any(_matches(name, pattern) for pattern in (*BUILT_IN_HOSTS, *extra))


def is_local(scope: Scope) -> bool:
    """Whether the request names this machine itself, as its own apps do; `tailscale serve`
    keeps the name a client elsewhere asked for."""
    return _host_name(Headers(scope=scope).get("host") or "") in LOCAL_HOSTS


def _host_name(host: str) -> str:
    """The lowercase name without port or trailing dot; IPv6 keeps its brackets. "" for
    anything but a name or IPv6 literal with an optional numeric port.
    """
    match = _HOST.fullmatch(host.strip().lower())
    return "" if match is None else match["name"].rstrip(".")


def _matches(name: str, pattern: str) -> bool:
    if pattern.startswith("*."):
        return name.endswith(pattern[1:])
    return name == pattern
