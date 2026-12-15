import asyncio
import io
import logging
from collections.abc import AsyncGenerator, AsyncIterator, Iterator
from contextlib import asynccontextmanager
from typing import ClassVar

import httpx
import pytest
import uvicorn
from fastapi import FastAPI
from fastapi.responses import StreamingResponse

from nestd import server as server_module
from nestd.logging_setup import ENGINE_STDERR_LOGGER, configure_logging
from nestd.server import HOST, run_uvicorn


@pytest.fixture
def restore_logging() -> Iterator[None]:
    root = logging.getLogger()
    handlers, level = root.handlers[:], root.level
    yield
    root.handlers[:] = handlers
    root.setLevel(level)


@pytest.mark.usefixtures("restore_logging")
def test_logging_goes_to_the_given_stream_in_a_concise_format() -> None:
    stream = io.StringIO()

    configure_logging(stream)
    logging.getLogger("nestd.test").info("hello %s", "world")
    logging.getLogger("nestd.test").debug("hidden")

    line = stream.getvalue()
    assert line.endswith(" INFO nestd.test: hello world\n")
    assert "hidden" not in line


@pytest.fixture
def restore_http_client_loggers() -> Iterator[None]:
    loggers = [logging.getLogger(name) for name in ("httpx", "httpcore")]
    levels = [logger.level for logger in loggers]
    yield
    for logger, level in zip(loggers, levels, strict=True):
        logger.setLevel(level)


@pytest.mark.usefixtures("restore_logging", "restore_http_client_loggers")
def test_http_client_request_lines_are_not_logged_because_urls_carry_secrets() -> None:
    stream = io.StringIO()

    configure_logging(stream)
    logging.getLogger("httpx").info("HTTP Request: POST https://web.push.apple.com/secret-token")
    logging.getLogger("httpcore.connection").info("connect_tcp.started host='web.push.apple.com'")
    logging.getLogger("httpx").warning("kept")

    output = stream.getvalue()
    assert "secret-token" not in output
    assert "connect_tcp" not in output
    assert output.endswith(" WARNING httpx: kept\n")


@pytest.fixture
def restore_engine_stderr_logger() -> Iterator[None]:
    logger = logging.getLogger(ENGINE_STDERR_LOGGER)
    level = logger.level
    yield
    logger.setLevel(level)


@pytest.mark.usefixtures("restore_logging", "restore_engine_stderr_logger")
def test_claude_codes_stderr_reaches_the_daemon_log_at_debug_level() -> None:
    """BUG-82: MCP, hook and CLI warnings show in daemon.log again."""
    stream = io.StringIO()

    configure_logging(stream)
    logging.getLogger(ENGINE_STDERR_LOGGER).debug("MCP server failed to start")
    logging.getLogger("nestd.test").debug("hidden")

    output = stream.getvalue()
    assert output.endswith(f" DEBUG {ENGINE_STDERR_LOGGER}: MCP server failed to start\n")
    assert "hidden" not in output


class FakeServer:
    instances: ClassVar[list["FakeServer"]] = []

    def __init__(self, config: uvicorn.Config) -> None:
        self.config = config
        self.served = False
        FakeServer.instances.append(self)

    async def serve(self) -> None:
        self.served = True


async def test_uvicorn_serves_on_localhost_only(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(uvicorn, "Server", FakeServer)
    app = FastAPI()

    await run_uvicorn(app, 9123)

    (server,) = FakeServer.instances
    assert server.served is True
    assert server.config.app is app
    assert server.config.host == HOST == "127.0.0.1"
    assert server.config.port == 9123
    assert server.config.lifespan == "on"
    assert server.config.log_config is None


async def test_a_stop_does_not_wait_for_a_reply_that_never_ends(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """B177.9: a local model's reply streams through the server, and held a restart for minutes."""
    servers: list[uvicorn.Server] = []

    class KeptServer(uvicorn.Server):
        def __init__(self, config: uvicorn.Config) -> None:
            super().__init__(config)
            servers.append(self)

    monkeypatch.setattr(uvicorn, "Server", KeptServer)
    monkeypatch.setattr(server_module, "CLOSE_SECONDS", 1)
    agents_stopped = asyncio.Event()

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncGenerator[None]:
        yield
        agents_stopped.set()

    app = FastAPI(lifespan=lifespan)

    async def endless() -> AsyncIterator[bytes]:
        while True:
            yield b"data: word\n\n"
            await asyncio.sleep(0.05)

    @app.get("/stream")
    async def stream() -> StreamingResponse:  # pyright: ignore[reportUnusedFunction]
        return StreamingResponse(endless(), media_type="text/event-stream")

    serving = asyncio.create_task(run_uvicorn(app, 0))
    async with asyncio.timeout(20):
        while not (servers and servers[0].started):  # noqa: ASYNC110
            await asyncio.sleep(0.01)
        port = servers[0].servers[0].sockets[0].getsockname()[1]
        async with (
            httpx.AsyncClient() as client,
            client.stream("GET", f"http://{HOST}:{port}/stream") as reply,
        ):
            words = reply.aiter_bytes()  # kept: dropping it would close the connection
            await anext(words)
            servers[0].should_exit = True
            await serving

    assert agents_stopped.is_set()
