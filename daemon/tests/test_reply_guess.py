"""B179.1: Nest guesses the next message in chats whose engine suggests none itself."""

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path

import pytest

from nestd.sessions.models import SessionState
from nestd.sessions.reply_guess import clean_guess
from nestd.storage.db import Database
from tests.async_support import until
from tests.fake_provider import reply
from tests.fakes import FakeClock
from tests.session_support import Env


@pytest.fixture
async def env(tmp_path: Path, db: Database, clock: FakeClock) -> AsyncIterator[Env]:
    environment = Env(tmp_path, db, clock)
    await environment.register()
    yield environment
    await environment.manager.shutdown()


async def guesses_done(env: Env) -> None:
    await asyncio.gather(*env.manager.guesser.guessing.values())


async def test_a_guess_from_a_small_call_waits_in_the_chat(env: Env) -> None:
    env.provider.suggesting = False
    env.provider.script(reply("Shall I add tests too?"), reply('"Yes, add the tests"'))
    created = await env.create("Fix the login bug")
    await env.reach(created.id, SessionState.IDLE)

    await until(lambda: env.manager.suggestion(created.id) == "Yes, add the tests")
    chat, call = env.provider.runs
    # A call of its own, outside the chat and its history, that reads the last messages.
    assert call is not chat
    assert call.spec.cwd != chat.spec.cwd
    assert not call.spec.keep_history
    asked = call.inputs[0].text
    assert "Fix the login bug" in asked
    assert "Shall I add tests too?" in asked
    assert len(chat.inputs) == 1


@pytest.mark.parametrize("case", ["engine suggests", "switched off", "no guess"])
async def test_no_guess_is_offered(env: Env, case: str) -> None:
    env.provider.suggesting = case == "engine suggests"
    env.suggest_replies = case != "switched off"
    env.provider.script(reply("Done."), reply("NONE"))
    created = await env.create()
    await env.reach(created.id, SessionState.IDLE)
    await guesses_done(env)

    assert env.manager.suggestion(created.id) is None
    assert len(env.provider.runs) == (2 if case == "no guess" else 1)


def test_the_guess_is_its_first_line_without_quotes() -> None:
    assert clean_guess("'Run the tests'\nBecause...") == "Run the tests"
    assert clean_guess("None.") is None
    assert clean_guess("  ") is None
    assert clean_guess(None) is None
