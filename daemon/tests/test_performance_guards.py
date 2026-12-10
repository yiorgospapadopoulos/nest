"""B177.8.14: what keeps the daemon's reading fast, so that a later change cannot quietly
undo it."""

import ast
import asyncio
from pathlib import Path

import pytest

import nestd
from tests.api_client import running_api
from tests.fake_provider import reply
from tests.fakes import FakeClock, FakeSecretStore
from tests.git_support import init_repo
from tests.test_api_sessions import create, reach

# Subscribers that really take in every event, by file: the slow client the performance
# check plays is sent all of them, as a socket is.
TAKES_EVERYTHING = {"perf/collectors/load.py"}
# What the apps ask for when they open and when a chat opens.
OPENING = (
    "/api/devices",
    "/api/repos",
    "/api/sessions",
    "/api/approvals?status=pending",
    "/api/claude-chats",
    "/api/pixies",
    "/api/artifacts",
    "/api/goals",
    "/api/events/last",
    "/api/sessions/{id}",
    "/api/sessions/{id}/events",
    "/api/sessions/{id}/events?newest=true&limit=50",
)


async def test_opening_the_app_never_waits_for_a_write(
    tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore
) -> None:
    """Every request once wrote when its device was last seen, so one long write, such as a
    busy chat's, held up everything on screen."""
    async with running_api(tmp_path, clock, secrets, script=[reply("Done.")]) as api:
        await api.http.post("/api/repos", json={"path": str(init_repo(tmp_path / "repo"))})
        session_id = str((await create(api))["id"])
        await reach(api, session_id, "idle")
        assert (await api.http.get("/api/sessions")).status_code == 200

        async with api.ctx.db._lock:  # pyright: ignore[reportPrivateUsage]
            for path in OPENING:
                answer = await asyncio.wait_for(api.http.get(path.format(id=session_id)), 5)
                assert answer.status_code == 200, path


def _unfiltered(tree: ast.AST) -> list[int]:
    return [
        node.lineno
        for node in ast.walk(tree)
        if isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and node.func.attr in ("subscribe", "stream")
        and "bus" in ast.unparse(node.func.value)
        # The filter is the second argument.
        and len(node.args) < 2
        and not any(keyword.arg == "accepts" for keyword in node.keywords)
    ]


def test_every_subscriber_says_which_events_it_wants() -> None:
    root = Path(nestd.__file__).parent
    found = {
        f"{path.relative_to(root)}:{line}"
        for path in sorted(root.rglob("*.py"))
        if path.relative_to(root).as_posix() not in TAKES_EVERYTHING
        for line in _unfiltered(ast.parse(path.read_text(encoding="utf-8")))
    }

    assert found == set(), "pass `accepts=only(...)`: without it every token wakes the subscriber"


@pytest.mark.parametrize(
    ("call", "lines"),
    [
        ("self._bus.subscribe(after)", [1]),
        ("bus.stream()", [1]),
        ("self._bus.subscribe(after, accepts=only(types.NOTIFY))", []),
        ("bus.stream(after, choice, joined)", []),
        ("client.stream('GET', url)", []),
    ],
)
def test_the_guard_tells_a_filtered_subscriber(call: str, lines: list[int]) -> None:
    assert _unfiltered(ast.parse(call)) == lines
