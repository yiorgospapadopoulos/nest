"""Compressed answers for clients on other machines (B177.8.14): the iPhone and the Linux
app get chats and lists over a network, where JSON shrinks to a fraction. Apps on this
machine get them as they are: there is no network to save, and compressing a long chat takes
longer than reading it.
"""

from starlette.middleware.gzip import GZipMiddleware
from starlette.types import ASGIApp, Receive, Scope, Send

from nestd.api.hosts import is_local

MINIMUM_SIZE = 1024
# Nearly as small as the slowest level, at a small part of its time.
LEVEL = 4


class RemoteGZipMiddleware:
    """Starlette's own leaves event streams, images and what is already compressed alone."""

    def __init__(self, app: ASGIApp) -> None:
        self._app = app
        self._compressed = GZipMiddleware(app, minimum_size=MINIMUM_SIZE, compresslevel=LEVEL)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        local = scope["type"] != "http" or is_local(scope)
        await (self._app if local else self._compressed)(scope, receive, send)
