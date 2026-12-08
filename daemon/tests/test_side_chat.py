"""Tests for side chats (B177.8): context carry-over, main-thread isolation, follow-ups,
bringing answers back into the main chat, stopping, and discarding.
"""

import asyncio
from pathlib import Path

import httpx

from nestd.api.app import create_app
from nestd.context import AppContext
from nestd.events import types
from nestd.pixies.agents import EDIT_TOOLS
from nestd.providers.base import PermissionRequest, PlanRequest, QuestionRequest, ResultInfo
from nestd.sessions.models import CreateSession, Session, SessionState
from nestd.sessions.side_chat import SideChatBringBack, format_brought_back
from tests.api_support import build_context, local_token
from tests.async_support import until
from tests.fake_provider import FakeProvider, FakeRun, reply
from tests.fakes import FakeClock, FakeSecretStore
from tests.git_support import init_repo


async def _make_session(
    tmp_path: Path,
    clock: FakeClock,
    secrets: FakeSecretStore,
    provider: FakeProvider,
) -> tuple[AppContext, Session]:
    repo_dir = tmp_path / "demo"
    init_repo(repo_dir)
    ctx = await build_context(tmp_path, clock, secrets, provider=provider)
    await ctx.repos.register(repo_dir, "demo")
    session = await ctx.sessions.create(
        CreateSession(repo="demo", prompt="How should we structure the cache?", mode="in_place")
    )
    await until(lambda: _is_idle(ctx, session.id))
    return ctx, session


async def _is_idle(ctx: AppContext, session_id: str) -> bool:
    return (await ctx.sessions.get(session_id)).state is SessionState.IDLE


async def test_side_chat_carries_context_and_isolates_main_thread(
    tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore
) -> None:
    provider = FakeProvider()
    provider.script(
        reply("Use an LRU cache with a 60-second TTL."),
        reply("Because TTL prevents stale entries after writes."),
    )
    ctx, session = await _make_session(tmp_path, clock, secrets, provider)
    try:
        main_events_before = await ctx.bus.session_events(session.id)
        assert len(provider.runs) == 1

        view = await ctx.side_chats.send(session.id, "Why choose a 60s TTL?")
        assert view.state == "running"
        assert len(view.messages) == 1
        assert view.messages[0].role == "user"

        await until(lambda: _side_idle(ctx, session.id))
        done = await ctx.side_chats.get(session.id)
        assert done is not None
        assert done.state == "idle"
        assert [m.role for m in done.messages] == ["user", "assistant"]
        assert done.messages[1].text == "Because TTL prevents stale entries after writes."

        # Context carry-over: the side-chat run got the main conversation and ran read-only
        # without persisting engine history.
        assert len(provider.runs) == 2
        side_run = provider.runs[1]
        assert side_run.spec.keep_history is False
        assert side_run.spec.disallowed_tools == EDIT_TOOLS
        assert side_run.spec.guard_git is True
        assert side_run.spec.guard_worktrees is True
        prompt = side_run.inputs[0].text
        assert "How should we structure the cache?" in prompt
        assert "Use an LRU cache with a 60-second TTL." in prompt
        assert "Why choose a 60s TTL?" in prompt

        # Read-only approval handler allows reads and refuses writes/commands/prompts.
        read_decision = await side_run.handler.decide(PermissionRequest("Read", {"path": "a.py"}))
        assert read_decision.behavior == "allow"
        bash_decision = await side_run.handler.decide(PermissionRequest("Bash", {"command": "rm"}))
        assert bash_decision.behavior == "deny"
        plan_decision = await side_run.handler.review_plan(PlanRequest("plan"))
        assert plan_decision.approved is False
        question_answer = await side_run.handler.ask(QuestionRequest(questions=()))
        assert question_answer.answers is None

        # Isolation: main chat's persisted transcript is completely untouched (no new user,
        # assistant, turn, or side-chat events persisted, only async post-turn metadata allowed).
        transcript_types = {
            types.SESSION_USER_MESSAGE,
            types.SESSION_MESSAGE,
            types.SESSION_RESULT,
        }
        main_events_after = await ctx.bus.session_events(session.id)
        assert [e.id for e in main_events_after if e.type in transcript_types] == [
            e.id for e in main_events_before if e.type in transcript_types
        ]
        assert not any(e.type.startswith("side_chat.") for e in main_events_after)
        assert "Why choose a 60s TTL?" not in str([e.payload for e in main_events_after])
        assert "TTL prevents stale entries" not in str([e.payload for e in main_events_after])
        assert len(provider.runs[0].inputs) == 1
    finally:
        await ctx.side_chats.shutdown()
        await ctx.sessions.shutdown()
        await ctx.close()


async def test_side_chat_follow_up_and_incremental_main_context(
    tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore
) -> None:
    provider = FakeProvider()
    provider.script(
        reply("Initial plan."),
        reply("First side reply."),
        reply("Main follow-up reply."),
        reply("Second side reply."),
    )
    ctx, session = await _make_session(tmp_path, clock, secrets, provider)
    try:
        await ctx.side_chats.send(session.id, "Side Q1")
        await until(lambda: _side_idle(ctx, session.id))

        # Main chat advances while the side chat stays open.
        before_count = len(await ctx.bus.session_events(session.id))
        await ctx.sessions.send(session.id, "Actually switch to SQLite.", [])
        await until(
            lambda: _has_reply_and_idle(ctx, session.id, before_count, "Main follow-up reply.")
        )

        # Follow-up reuses the live side-chat run and includes the new main-chat messages.
        await ctx.side_chats.send(session.id, "Side Q2")
        await until(lambda: _side_idle(ctx, session.id))

        assert len(provider.runs) == 2
        side_run = provider.runs[1]
        assert len(side_run.inputs) == 2
        second_prompt = side_run.inputs[1].text
        assert "Actually switch to SQLite." in second_prompt
        assert "Main follow-up reply." in second_prompt
        assert "Side Q2" in second_prompt
    finally:
        await ctx.side_chats.shutdown()
        await ctx.sessions.shutdown()
        await ctx.close()


async def test_side_chat_bring_back_and_discard(
    tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore
) -> None:
    provider = FakeProvider()
    provider.script(
        reply("Main answer 1."),
        reply("Use WAL mode for concurrent reads."),
        reply("Got it, switching to WAL mode."),
    )
    ctx, session = await _make_session(tmp_path, clock, secrets, provider)
    try:
        await ctx.side_chats.send(session.id, "Should we enable WAL mode?")
        await until(lambda: _side_idle(ctx, session.id))

        side = await ctx.side_chats.get(session.id)
        assert side is not None
        answer_id = side.messages[1].id

        before_count = len(await ctx.bus.session_events(session.id))
        result = await ctx.side_chats.bring_back(
            session.id, SideChatBringBack(message_id=answer_id, note="Let's go with this:")
        )
        assert result.id == session.id
        await until(
            lambda: _has_reply_and_idle(
                ctx, session.id, before_count, "Got it, switching to WAL mode."
            )
        )

        # The main chat received the formatted side-chat answer as a user message.
        main_events = await ctx.bus.session_events(session.id)
        user_texts = [
            str(e.payload.get("text", ""))
            for e in main_events
            if e.type == types.SESSION_USER_MESSAGE
        ]
        expected = format_brought_back(
            "Use WAL mode for concurrent reads.",
            question="Should we enable WAL mode?",
            note="Let's go with this:",
        )
        assert expected in user_texts

        # Side chat marks the answer as brought back until closed.
        after = await ctx.side_chats.get(session.id)
        assert after is not None
        assert after.messages[1].brought_back is True

        # Discarding closes the side run and clears the side chat cleanly.
        side_run = provider.runs[1]
        await ctx.side_chats.close(session.id)
        assert side_run.closed is True
        assert await ctx.side_chats.get(session.id) is None
    finally:
        await ctx.side_chats.shutdown()
        await ctx.sessions.shutdown()
        await ctx.close()


async def test_side_chat_stop_and_http_routes(
    tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore
) -> None:
    gate = asyncio.Event()

    async def slow_side_turn(run: FakeRun) -> None:
        await run.sink.text_delta("Partial answer...")
        await gate.wait()
        await run.sink.result(
            ResultInfo(is_error=False, subtype="success", duration_ms=10, num_turns=1, errors=[])
        )

    provider = FakeProvider()
    provider.script(
        reply("Main reply."),
        slow_side_turn,
        reply("Quick reply."),
        reply("Main ack."),
    )
    repo_dir = tmp_path / "demo"
    init_repo(repo_dir)
    ctx = await build_context(tmp_path, clock, secrets, provider=provider)
    await ctx.repos.register(repo_dir, "demo")
    app = create_app(ctx, restart=lambda: None, loops=False)
    transport = httpx.ASGITransport(app=app)
    try:
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(
                transport=transport,
                base_url="https://mac.tailnet.ts.net",
                headers={"Authorization": f"Bearer {local_token(secrets)}"},
            ) as client,
        ):
            created = await client.post(
                "/api/sessions",
                json={"repo": "demo", "prompt": "Start work", "mode": "in_place"},
            )
            assert created.status_code == 201
            session_id = created.json()["id"]
            await until(lambda: _is_idle(ctx, session_id))

            # No side chat yet.
            empty = await client.get(f"/api/sessions/{session_id}/side-chat")
            assert empty.status_code == 200
            assert empty.json() is None

            # Bringing back when empty returns 409.
            bring_empty = await client.post(
                f"/api/sessions/{session_id}/side-chat/bring-back", json={}
            )
            assert bring_empty.status_code == 409
            assert bring_empty.json()["code"] == "no_side_answer"

            # Start slow side question; sending a second while running returns 409.
            started = await client.post(
                f"/api/sessions/{session_id}/side-chat/messages",
                json={"text": "First side question"},
            )
            assert started.status_code == 202
            assert started.json()["state"] == "running"

            busy = await client.post(
                f"/api/sessions/{session_id}/side-chat/messages",
                json={"text": "Too soon"},
            )
            assert busy.status_code == 409
            assert busy.json()["code"] == "side_chat_busy"

            # Stop it cleanly.
            stopped = await client.post(f"/api/sessions/{session_id}/side-chat/stop")
            assert stopped.status_code == 202
            assert stopped.json()["state"] == "idle"

            # Ask another question and bring it back with close=True.
            asked = await client.post(
                f"/api/sessions/{session_id}/side-chat/messages",
                json={"text": "Second side question"},
            )
            assert asked.status_code == 202
            await until(lambda: _side_idle(ctx, session_id))

            brought = await client.post(
                f"/api/sessions/{session_id}/side-chat/bring-back",
                json={"close": True},
            )
            assert brought.status_code == 202
            await until(lambda: _is_idle(ctx, session_id))

            # Side chat was closed by close=True.
            after = await client.get(f"/api/sessions/{session_id}/side-chat")
            assert after.status_code == 200
            assert after.json() is None

            # DELETE is idempotent on an existing session and 404 on unknown session.
            deleted = await client.delete(f"/api/sessions/{session_id}/side-chat")
            assert deleted.status_code == 204
            missing = await client.get("/api/sessions/nonexistent/side-chat")
            assert missing.status_code == 404

    finally:
        await ctx.close()


async def _side_idle(ctx: AppContext, session_id: str) -> bool:
    view = await ctx.side_chats.get(session_id)
    return view is not None and view.state == "idle"


async def _has_reply_and_idle(
    ctx: AppContext, session_id: str, before_count: int, text: str
) -> bool:
    if not await _is_idle(ctx, session_id):
        return False
    events = await ctx.bus.session_events(session_id)
    if len(events) <= before_count:
        return False
    return any(text in str(e.payload) for e in events[before_count:])
