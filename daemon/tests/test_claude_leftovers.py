"""B177.9: on Linux the agents of a killed daemon live on, and held their chats as open
elsewhere, so a chat cut off by a crash did not carry on.
"""

import os
import signal
import sqlite3
import subprocess
import sys
from collections.abc import Generator
from pathlib import Path

import pytest

from nestd.claude_sessions.leftovers import end_leftovers
from nestd.claude_sessions.live import LiveChats, pid_alive
from tests.api_client import running_api
from tests.claude_support import CHAT_A, ClaudeHome
from tests.fake_provider import reply
from tests.fakes import FakeClock, FakeSecretStore
from tests.test_carry_on import notes, reach, start_chat

AGENT = [sys.executable, "-c", "import time; time.sleep(60)", "claude", "stream-json"]


def orphan(command: list[str]) -> int:
    """A process whose parent is gone, as an agent is when its daemon was killed."""
    starts = (
        "import subprocess, sys;"
        "quiet = subprocess.DEVNULL;"
        "print(subprocess.Popen(sys.argv[1:], stdout=quiet, stderr=quiet).pid)"
    )
    done = subprocess.run(  # noqa: S603
        [sys.executable, "-c", starts, *command], capture_output=True, text=True, check=True
    )
    return int(done.stdout)


@pytest.fixture
def lost_agent() -> Generator[int]:
    pid = orphan(AGENT)
    yield pid
    if pid_alive(pid):
        os.kill(pid, signal.SIGKILL)


async def test_a_chat_carries_on_after_a_crash_that_left_its_agent_running(
    tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore, lost_agent: int
) -> None:
    async with running_api(tmp_path, clock, secrets) as first:
        session_id = await start_chat(first, tmp_path)
        database = first.ctx.paths.db_path
        claude_dir = first.ctx.paths.claude_dir
    assert claude_dir is not None
    # As a kill leaves it: in the middle of its turn, its agent still there.
    with sqlite3.connect(database) as db:
        db.execute("UPDATE sessions SET state = 'running', provider_session_id = ?", (CHAT_A,))
    ClaudeHome(claude_dir).open_chat(lost_agent, CHAT_A, entrypoint="sdk-py")

    async with running_api(tmp_path, clock, secrets, script=[reply("done")]) as second:
        await reach(second, session_id, "idle")
        assert len(await notes(second, session_id)) == 1
    assert not pid_alive(lost_agent)


async def test_only_an_agent_that_lost_its_daemon_is_ended(tmp_path: Path) -> None:
    home = ClaudeHome(tmp_path)
    # Another daemon's agent, a process that got an old agent's number, and the user's own
    # Claude Code in a terminal.
    owned = subprocess.Popen(AGENT)  # noqa: ASYNC220, S603
    other = orphan([sys.executable, "-c", "import time; time.sleep(60)"])
    terminal = orphan(AGENT)
    try:
        home.open_chat(owned.pid, CHAT_A, entrypoint="sdk-py")
        home.open_chat(other, CHAT_A, entrypoint="sdk-py")
        home.open_chat(terminal, CHAT_A, entrypoint="cli")

        await end_leftovers(LiveChats(tmp_path), {CHAT_A})

        assert owned.poll() is None
        assert pid_alive(other)
        assert pid_alive(terminal)
    finally:
        owned.kill()
        owned.wait()
        os.kill(other, signal.SIGKILL)
        os.kill(terminal, signal.SIGKILL)
