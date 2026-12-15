"""Ends the agents a killed daemon left running (B177.9).

A daemon that stops ends its agents itself. One that is killed cannot, and on Linux its agents
live on: they would keep working with nobody watching, and hold their chats as open elsewhere,
so the chats could not carry on.
"""

import asyncio
import logging
import os
import signal
from collections.abc import Collection

from nestd.claude_sessions.live import LiveChats, pid_alive

logger = logging.getLogger(__name__)

# How long an agent has to end after SIGTERM before it gets SIGKILL.
GRACE_SECONDS = 5.0
_CHECK_SECONDS = 0.05
# Who takes over a process whose parent is gone, next to process 1: a user's own systemd.
_REAPER = "systemd"


async def end_leftovers(live: LiveChats, claude_ids: Collection[str]) -> None:
    """Ends the Agent SDK processes that have these chats open and lost their daemon. One
    whose parent still runs belongs to it, and is left alone.
    """
    found = await asyncio.to_thread(live.sdk_runs, claude_ids)
    pids = [pid for pid in found if await _lost_agent(pid)]
    if not pids:
        return
    logger.info("ending %s agent(s) the last daemon left running", len(pids))
    _signal(pids, signal.SIGTERM)
    deadline = asyncio.get_running_loop().time() + GRACE_SECONDS
    while (  # noqa: ASYNC110 - a process that is not ours cannot be waited for
        any(map(pid_alive, pids)) and asyncio.get_running_loop().time() < deadline
    ):
        await asyncio.sleep(_CHECK_SECONDS)
    _signal([pid for pid in pids if pid_alive(pid)], signal.SIGKILL)


async def _lost_agent(pid: int) -> bool:
    """Whether this is an agent's process, not another that got its number since, and its
    parent is gone.
    """
    command = await _ps("command=", pid)
    if "claude" not in command or "stream-json" not in command:
        return False
    parent = await _ps("ppid=", pid)
    if not parent.isdigit():
        return False
    return parent == "1" or await _ps("comm=", int(parent)) == _REAPER


async def _ps(column: str, pid: int) -> str:
    """One column of `ps` for the process; empty when it cannot be read."""
    try:
        process = await asyncio.create_subprocess_exec(
            "ps",
            "-ww",
            "-o",
            column,
            "-p",
            str(pid),
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
    except OSError:
        return ""
    output, _ = await process.communicate()
    return output.decode(errors="replace").strip()


def _signal(pids: Collection[int], number: signal.Signals) -> None:
    for pid in pids:
        try:
            os.kill(pid, number)
        except ProcessLookupError:
            continue  # ended meanwhile
        except OSError as error:
            logger.warning("agent process %s was not signalled (%s)", pid, error)
