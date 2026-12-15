"""Orchestrator chats (B177.8.1): a chat the user started starts chats only after the user
says yes on a card, up to `[limits] max_spawned_chats` working at once; those chats cannot
start chats, cannot push unless agents may, and each one's finish wakes the chat up.
"""

import asyncio

import pytest
from pydantic import JsonValue

from nestd.approvals.models import Approval, ApprovalStatus
from nestd.config.models import LimitSettings
from nestd.context import AppContext
from nestd.events import types
from nestd.orchestrator.tools import DECLINED, OFF, ORCHESTRATOR_TOOL_NAMES
from nestd.pixies.reports import REPORT_HEAD, REPORT_TAIL
from nestd.providers.base import AgentTool, ToolRefusedError
from nestd.sessions.models import NewSession, Session, SessionState
from tests.async_support import until
from tests.fake_provider import FakeProvider, FakeRun, reply, until_interrupted
from tests.pixie_nest_support import ctx, idle, make_boss, provider, user_chat
from tests.test_pixie_reports import Delivered, stored, watcher
from tests.tool_support import tool_text

__all__ = ["ctx", "provider"]


def run_of(provider: FakeProvider, session: Session) -> FakeRun:
    return next(run for run in provider.runs if run.spec.cwd == session.cwd)


def tools_of(provider: FakeProvider, session: Session) -> dict[str, AgentTool]:
    return {tool.name: tool for tool in run_of(provider, session).spec.nest_tools}


async def orchestrator(
    ctx: AppContext, provider: FakeProvider
) -> tuple[Session, dict[str, AgentTool]]:
    chat = await user_chat(ctx, provider)
    return chat, tools_of(provider, chat)


def limit(ctx: AppContext, **values: JsonValue) -> None:
    limits = LimitSettings.model_validate({**ctx.settings.limits.model_dump(), **values})
    ctx.settings = ctx.settings.model_copy(update={"limits": limits})


async def cards_waiting(ctx: AppContext) -> list[Approval]:
    return [
        a
        for a in await ctx.approvals.list_approvals(ApprovalStatus.PENDING)
        if a.payload.get("tool") == "start_chat"
    ]


async def card(ctx: AppContext) -> Approval:
    async def shown() -> bool:
        return bool(await cards_waiting(ctx))

    await until(shown)
    (approval,) = await cards_waiting(ctx)
    return approval


async def answer(ctx: AppContext, behavior: str) -> Approval:
    approval = await card(ctx)
    await ctx.approvals.resolve(
        approval.id, {"behavior": behavior, "message": None, "always": False}
    )
    return approval


async def children(ctx: AppContext, chat: Session) -> list[Session]:
    return [s for s in await ctx.sessions.list_sessions() if s.started_by_session == chat.id]


async def reports(ctx: AppContext, chat_id: str) -> list[str]:
    return [
        str(e.payload["text"])
        for e in await ctx.bus.session_events(chat_id)
        if e.type == types.SESSION_USER_MESSAGE and e.payload.get("origin") == "report_back"
    ]


async def start(tools: dict[str, AgentTool], *prompts: str) -> "asyncio.Task[str]":
    chats: list[JsonValue] = [{"prompt": prompt} for prompt in prompts]
    return asyncio.create_task(tool_text(tools["start_chat"], {"chats": chats}))


async def test_the_cards_text_holds_each_chats_whole_task(
    ctx: AppContext, provider: FakeProvider
) -> None:
    """The Mac's Needs you shows only this text, so a cut task would be approved unseen."""
    _, tools = await orchestrator(ctx, provider)
    task = "Fix the typo.\n\nThen delete the old tests."

    call = await start(tools, task, "Write the notes")
    shown = await answer(ctx, "deny")
    with pytest.raises(ToolRefusedError):
        await call

    reason = str(shown.payload["reason"])
    assert task in reason
    assert "Write the notes" in reason


@pytest.mark.parametrize("can_push", [False, True])
async def test_a_started_chat_works_apart_reports_back_and_cannot_start_chats(
    ctx: AppContext, provider: FakeProvider, can_push: bool
) -> None:
    limit(ctx, can_push=can_push)
    chat, tools = await orchestrator(ctx, provider)
    assert set(ORCHESTRATOR_TOOL_NAMES) <= set(tools)
    provider.script(reply("notes written"), reply("Noted."))

    call = await start(tools, "Write the release notes")
    shown = await answer(ctx, "allow")
    text = await call

    (child,) = await children(ctx, chat)
    child = await idle(ctx, child.id)
    assert shown.payload["user_only"] is True
    assert shown.payload["always"] is False
    assert shown.payload["chats"] == [
        {
            "title": child.title,
            "prompt": "Write the release notes",
            "project": "web",
            "engine": chat.provider,
            "model": chat.model,
            "effort": chat.effort,
            "permission_mode": chat.permission_mode,
            "worktree": True,
            "branch": None,
        }
    ]
    assert f"Started chat {child.id}" in text
    # Its own worktree, apart from the chat's. It moves like the user's own chats, so it
    # and the pixies it calls, such as a closer, can remove that worktree (D234).
    assert child.worktree_path is not None
    assert child.cwd != chat.cwd
    assert child.movable
    child_run = run_of(provider, child)
    child_tools = {t.name for t in child_run.spec.nest_tools}
    assert not set(ORCHESTRATOR_TOOL_NAMES) & child_tools
    assert "worktree" in child_tools
    assert child_run.spec.guard_git is not can_push
    first = next(
        e for e in await ctx.bus.session_events(child.id) if e.type == types.SESSION_USER_MESSAGE
    )
    assert first.payload["from_chat"] == chat.id
    cards = [e.payload for e in await ctx.bus.session_events(chat.id) if e.type == types.PIXIE_CARD]
    assert cards == [{"kind": "session", "session_id": child.id}]
    # Its finish wakes the chat that started it.
    await until(lambda: _reported(ctx, chat.id))
    (report,) = await reports(ctx, chat.id)
    assert report.splitlines() == [
        REPORT_HEAD,
        f"- {child.title} (web, chat {child.id}): idle",
        REPORT_TAIL,
    ]
    assert (await ctx.sessions.get(child.id)).pixie_batch is None


async def test_nothing_starts_when_the_user_says_no(
    ctx: AppContext, provider: FakeProvider
) -> None:
    chat, tools = await orchestrator(ctx, provider)

    call = await start(tools, "One", "Two")
    shown = await answer(ctx, "deny")

    with pytest.raises(ToolRefusedError, match=DECLINED):
        await call
    assert shown.payload["title"] == "Start 2 chats?"
    assert await children(ctx, chat) == []


async def test_the_limit_counts_working_chats_and_zero_turns_it_off(
    ctx: AppContext, provider: FakeProvider
) -> None:
    _chat, tools = await orchestrator(ctx, provider)
    limit(ctx, max_spawned_chats=0)
    with pytest.raises(ToolRefusedError) as off:
        await tool_text(tools["start_chat"], {"chats": [{"prompt": "One"}]})
    assert str(off.value) == OFF

    limit(ctx, max_spawned_chats=1)
    with pytest.raises(ToolRefusedError, match="can start 1 more"):
        await tool_text(tools["start_chat"], {"chats": [{"prompt": "One"}, {"prompt": "Two"}]})
    working = asyncio.Event()
    provider.script(until_interrupted(working))
    call = await start(tools, "Keep going")
    await answer(ctx, "allow")
    await call
    await working.wait()
    with pytest.raises(ToolRefusedError, match="1 are working now, so you can start 0 more"):
        await tool_text(tools["start_chat"], {"chats": [{"prompt": "Another"}]})
    # No card was shown for a start past the limit.
    assert await cards_waiting(ctx) == []


async def test_it_steers_stops_and_closes_only_chats_it_started(
    ctx: AppContext, provider: FakeProvider
) -> None:
    chat, tools = await orchestrator(ctx, provider)
    other = await user_chat(ctx, provider, "api")
    with pytest.raises(ToolRefusedError, match="only do that in chats you started"):
        await tool_text(tools["send_message"], {"id": other.id, "text": "hi"})
    working = asyncio.Event()
    provider.script(until_interrupted(working), reply("Fixed it."), reply("Thanks."))
    call = await start(tools, "Fix the build")
    await answer(ctx, "allow")
    await call
    (child,) = await children(ctx, chat)
    await working.wait()

    # A stop it asked for is not reported back to it.
    assert await tool_text(tools["stop_chat"], {"id": child.id}) == "Stopped the turn."
    await until(lambda: _state(ctx, child.id, SessionState.INTERRUPTED))
    await asyncio.sleep(0.05)
    assert await reports(ctx, chat.id) == []
    # A message it sends is, once that turn ends.
    assert await tool_text(tools["send_message"], {"id": child.id, "text": "Go on"}) == "Sent."
    await until(lambda: _reported(ctx, chat.id))
    (report,) = await reports(ctx, chat.id)
    assert f"chat {child.id}): idle" in report
    sent = [
        e.payload
        for e in await ctx.bus.session_events(child.id)
        if e.type == types.SESSION_USER_MESSAGE and e.payload.get("text") == "Go on"
    ]
    assert [p["from_chat"] for p in sent] == [chat.id]
    await idle(ctx, chat.id)

    await tool_text(tools["close_chat"], {"id": child.id})
    assert (await ctx.sessions.get(child.id)).state is SessionState.CLOSED


async def test_a_pixie_chat_gets_none_of_the_tools(ctx: AppContext, provider: FakeProvider) -> None:
    boss = await make_boss(ctx, provider)
    chat = await ctx.sessions.get(boss.chat_id)

    assert not set(ORCHESTRATOR_TOOL_NAMES) & set(tools_of(provider, chat))


def spawned(chat_id: str, title: str) -> NewSession:
    return NewSession(
        repo="web",
        title=title,
        prompt="p",
        mode="worktree",
        cwd=None,
        model=None,
        effort=None,
        permission_mode="default",
        provider="fake",
        started_by_session=chat_id,
        pixie_batch=f"{chat_id}:1",
    )


def plain(title: str) -> NewSession:
    return spawned("", title).model_copy(update={"started_by_session": None, "pixie_batch": None})


async def test_finishes_while_busy_go_in_one_report_after_a_restart(ctx: AppContext) -> None:
    chat = await stored(ctx, plain("Lead"), SessionState.IDLE)
    done = await stored(ctx, spawned(chat.id, "Docs"), SessionState.IDLE)
    failed = await stored(ctx, spawned(chat.id, "Tests"), SessionState.FAILED)
    running = await stored(ctx, spawned(chat.id, "Build"), SessionState.RUNNING)
    delivered = Delivered()

    # Busy: both finishes wait, and nothing is lost when the daemon stops.
    busy = watcher(ctx, delivered, busy={chat.id})
    await busy.state_changed(done)
    await busy.state_changed(failed)
    await busy.check_chat(chat.id)
    await busy.stop()
    assert delivered.sent == []

    # The next start delivers them as one message; the working one stays owed.
    after = watcher(ctx, delivered)
    await after.start()
    await until(lambda: bool(delivered.sent))
    await after.stop()
    ((to, text),) = delivered.sent
    assert to == chat.id
    assert text.splitlines() == [
        REPORT_HEAD,
        f"- Docs (web, chat {done.id}): idle",
        f"- Tests (web, chat {failed.id}): failed: no disk",
        REPORT_TAIL,
    ]
    store = ctx.sessions._store  # pyright: ignore[reportPrivateUsage]
    assert [s.id for s in await store.reports_for(chat.id)] == [running.id]


async def _state(ctx: AppContext, session_id: str, state: SessionState) -> bool:
    return (await ctx.sessions.get(session_id)).state is state


async def _reported(ctx: AppContext, chat_id: str) -> bool:
    return bool(await reports(ctx, chat_id))
