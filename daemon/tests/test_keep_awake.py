"""One helper keeps the machine awake for Autopilot and working chats alike (B177.1)."""

import asyncio
from collections.abc import Sequence
from typing import cast

import pytest

from nestd.platform import keep_awake
from nestd.platform.keep_awake import KeepAwake
from tests.api_support import FakeAwakeHelper


async def test_the_helper_runs_while_anyone_holds_it(monkeypatch: pytest.MonkeyPatch) -> None:
    def which(name: str) -> str:
        return f"/usr/bin/{name}"

    monkeypatch.setattr(keep_awake.shutil, "which", which)
    started: list[FakeAwakeHelper] = []

    async def spawn(_argv: Sequence[str]) -> asyncio.subprocess.Process:
        started.append(FakeAwakeHelper())
        return cast("asyncio.subprocess.Process", started[-1])

    awake = KeepAwake("macos", spawn=spawn)
    await awake.hold("autopilot")
    await awake.hold("chats")
    await awake.release("autopilot")
    still = (awake.held, started[0].returncode)
    await awake.release("chats")

    assert len(started) == 1
    assert still == (True, None)
    assert (awake.held, started[0].returncode) == (False, -15)
