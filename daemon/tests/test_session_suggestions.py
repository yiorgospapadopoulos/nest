"""B179: the engine's suggested next message, kept only while the chat waits for the user."""

import asyncio
from collections.abc import AsyncIterator
from contextlib import aclosing
from pathlib import Path

import pytest
from pydantic import JsonValue

from nestd.events import types
from nestd.events.bus import EventBus
from nestd.events.models import Event
from nestd.sessions import suggestions
from nestd.sessions.live import LiveSession
from nestd.sessions.models import CreateSession, SessionState
from nestd.storage.db import Database
from tests.async_support import until
from tests.fake_provider import FakeRun, Turn, reply
from tests.fakes import FakeClock
from tests.session_support import Env
from tests.test_session_conversation_rewind import two_turns


@pytest.fixture
async def env(tmp_path: Path, db: Database, clock: FakeClock) -> AsyncIterator[Env]:
    environment = Env(tmp_path, db, clock)
    await environment.register()
    yield environment
    await environment.manager.shutdown()


def suggesting(text: str, then: Turn) -> Turn:
    """The turn, then the engine's suggestion after its result, as Claude Code sends it."""

    async def turn(run: FakeRun) -> None:
        await then(run)
        await run.sink.suggestion(text)

    return turn


async def test_a_suggestion_waits_in_the_chat_until_the_next_turn_starts(env: Env) -> None:
    env.provider.script(suggesting("Yes, go ahead", reply("Shall I fix it?")), reply("Done"))
    created = await env.create()
    await env.reach(created.id, SessionState.IDLE)
    await until(lambda: env.manager.suggestion(created.id) == "Yes, go ahead")
    assert env.provider.runs[0].spec.suggest_replies

    await env.manager.send(created.id, "Yes, go ahead", [])
    await until(lambda: len(env.provider.runs[0].inputs) == 2)
    await env.reach(created.id, SessionState.IDLE)

    assert env.manager.suggestion(created.id) is None
    # Never part of the transcript.
    assert types.SESSION_SUGGESTION not in await env.event_types(created.id)


async def test_with_suggestions_off_engines_are_not_asked_and_none_is_kept(env: Env) -> None:
    env.suggest_replies = False
    env.provider.script(suggesting("Yes", reply("Shall I?")))
    created = await env.create()
    await env.reach(created.id, SessionState.IDLE)

    assert not env.provider.runs[0].spec.suggest_replies
    assert env.manager.suggestion(created.id) is None


async def test_chats_nobody_types_in_get_no_suggestions(env: Env) -> None:
    env.provider.script(reply("Checked"))
    by_client = await env.manager.create(
        CreateSession(repo="repo", prompt="Check it", title="Check it"),
        started_by_client="claude_code",
    )
    await env.reach(by_client.id, SessionState.IDLE)

    assert not env.provider.runs[0].spec.suggest_replies


@pytest.mark.usefixtures("engine_checkpoints_only")
async def test_rewinding_the_conversation_drops_the_suggestion(env: Env) -> None:
    session_id, _, second = await two_turns(env)
    live = env.manager._live[session_id]  # pyright: ignore[reportPrivateUsage]
    live.suggestion = "Thanks"

    await env.manager.rewind(session_id, second, dry_run=False, restore="conversation")

    assert env.manager.suggestion(session_id) is None


async def announced(bus: EventBus, events: list[Event], count: int) -> None:
    async with aclosing(
        bus.subscribe(accepts=lambda e: e.type == types.SESSION_SUGGESTION)
    ) as live:
        async for event in live:
            events.append(event)
            if len(events) == count:
                return


async def test_a_suggestion_is_announced_and_its_end_too(db: Database, clock: FakeClock) -> None:
    bus = EventBus(db, clock)
    live = LiveSession("s1")
    events: list[Event] = []
    listening = asyncio.create_task(announced(bus, events, 2))
    await until(lambda: bus.subscriber_count > 0)

    await suggestions.offer(bus, live, "  Run the tests  ")
    await suggestions.withdraw(bus, live)
    await asyncio.wait_for(listening, 5)

    sent: list[dict[str, JsonValue]] = [dict(event.payload) for event in events]
    assert sent == [{"text": "Run the tests"}, {"text": None}]
    assert all(event.id is None and event.session_id == "s1" for event in events)


async def test_a_suggestion_that_comes_once_the_next_turn_started_is_dropped(
    db: Database, clock: FakeClock
) -> None:
    bus = EventBus(db, clock)
    live = LiveSession("s1", turn_active=True)

    await suggestions.offer(bus, live, "Yes")

    assert live.suggestion is None
