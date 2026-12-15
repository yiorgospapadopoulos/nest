"""Side chats attached to any chat (B177.8): ask a side question seeded with the main
chat's context without adding its turns to the main thread, then optionally bring an
answer back into the main chat or discard the side chat cleanly.

Side chats live in memory and publish only ephemeral events, so they need no database
migration and never touch the main session's stored transcript. Their runs keep no engine
history where the engine allows it, and read only inside the chat's folders (B177.8.5):
an engine that cannot be held to that offers no side chat (`side_chat`). A side chat goes
with its chat: closed, merged, deleted or its project removed.
"""

import asyncio
import contextlib
import logging
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Annotated, Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, JsonValue, StringConstraints

from nestd.clock import Clock
from nestd.config.models import Effort
from nestd.events import types
from nestd.events.bus import AFTER_EVERY_EVENT, EventBus
from nestd.events.models import Event
from nestd.local.models import is_local
from nestd.local.run import LocalRun
from nestd.pixies.agents import EDIT_TOOLS
from nestd.providers.base import (
    AgentRun,
    MessageBlock,
    PermissionDecision,
    PermissionRequest,
    PlanDecision,
    PlanRequest,
    QuestionAnswer,
    QuestionRequest,
    ResultInfo,
    SessionSpec,
    TokenUsage,
    UserInput,
)
from nestd.providers.one_off import ReplySink
from nestd.sessions.errors import (
    NoWorkspaceError,
    SessionClosedError,
    SideChatBusyError,
    SideChatEmptyError,
)
from nestd.sessions.history import MAX_CHARS, SAID_TYPES, said, transcript_text
from nestd.sessions.local import LocalSource
from nestd.sessions.manager import SessionManager
from nestd.sessions.models import SendResult, Session, SessionState, Text

logger = logging.getLogger(__name__)

type SideChatState = Literal["idle", "running", "error"]
type SideChatRole = Literal["user", "assistant"]
type Usage = Callable[[str, TokenUsage, str | None, str | None], Awaitable[None]]
type ProjectFolder = Callable[[str], Path | None]

SIDE_CHAT_SYSTEM_PROMPT = (
    "You are in a side chat attached to a main conversation in Nest. "
    "Answer the user's side questions concisely using the main conversation's context. "
    "You may read files in the chat's folders; you cannot run commands, edit files, use "
    "the web or other tools. Your replies are not added to the main conversation: the user "
    "chooses whether to bring an answer back."
)
# Tools the run never gets, so the agent does not try them; the read guard refuses any
# other (`SessionSpec.read_roots`).
_NO_TOOLS = (*EDIT_TOOLS, "Bash", "WebFetch", "WebSearch", "Agent", "Task")
# A side question is quick: the chat's model, at this effort where the model takes one.
SIDE_EFFORT: Effort = "low"
# How much of the earlier side messages a fresh run is sent again, newest kept.
PRIOR_CHARS = MAX_CHARS // 8
# How many of the main chat's messages are read at a time, newest first.
_PAGE = 100
# How long Stop waits for the engine to end the answer before closing the run.
STOP_WAIT = timedelta(seconds=5)

_IDLE_CLOSE = timedelta(minutes=15)
# A side chat nobody asked anything for this long goes, messages and all.
_EXPIRE = timedelta(hours=24)


class SideChatMessage(BaseModel):
    """One turn in a side chat."""

    id: str
    role: SideChatRole
    text: str
    created_at: datetime
    brought_back: bool = False


class SideChatView(BaseModel):
    """The current state of a session's side chat, returned by the API and ephemeral events."""

    session_id: str
    state: SideChatState
    messages: list[SideChatMessage]
    streaming_text: str = ""
    error: str | None = None
    # An answer finished that nobody has opened the side chat to see yet.
    unread: bool = False


class SideChatSend(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: Text


class SideChatBringBack(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Assistant message id to bring back; None brings back the latest assistant answer.
    message_id: str | None = None
    # Optional short note prepended above the side-chat excerpt in the main chat.
    note: Annotated[str, StringConstraints(strip_whitespace=True)] | None = None
    # Close and discard the side chat after sending the answer into the main chat.
    close: bool = False


def build_side_chat_prompt(
    session: Session,
    main_events: Sequence[Event],
    question: str,
    *,
    prior_side_messages: Sequence[SideChatMessage] = (),
    incremental_only: bool = False,
) -> str:
    """Build the prompt sent to the side-chat engine run.

    On a fresh run (`incremental_only=False`), includes the main chat's metadata, transcript
    and any earlier side-chat messages before the new question. On an already-open run
    (`incremental_only=True`), prepends only new main-chat messages that arrived since the
    last side-chat turn, if any.
    """
    sections: list[str] = []
    if incremental_only:
        delta = transcript_text(main_events, max_chars=MAX_CHARS // 2)
        if delta is not None:
            sections.append(
                f"New messages in the main chat since your last reply:\n\n{delta}\n\n"
                "End of main chat updates."
            )
        sections.append(question)
        return "\n\n".join(sections)

    meta_parts = [f"Title: {session.title}", f"Project: {session.repo}"]
    if session.branch:
        meta_parts.append(f"Branch: {session.branch}")
    sections.append("Main chat metadata:\n" + "\n".join(meta_parts))

    history = transcript_text(main_events, max_chars=MAX_CHARS)
    if history is not None:
        sections.append(
            f"Main chat conversation so far (oldest first):\n\n{history}\n\n"
            "End of main chat conversation."
        )
    else:
        sections.append("The main chat has no messages yet.")

    prior_lines = _prior_lines(prior_side_messages)
    if prior_lines:
        sections.append(
            "Earlier messages in this side chat:\n\n"
            + "\n\n".join(prior_lines)
            + "\n\nEnd of earlier side chat."
        )

    sections.append(f"Side question from the user:\n{question}")
    return "\n\n".join(sections)


def _prior_lines(messages: Sequence[SideChatMessage]) -> list[str]:
    """The earlier side messages, newest kept within `PRIOR_CHARS`, oldest first."""
    kept: list[str] = []
    used = 0
    for message in reversed(messages):
        line = f"{'User' if message.role == 'user' else 'Assistant'}: {message.text}"
        if used + len(line) > PRIOR_CHARS:
            break
        kept.append(line)
        used += len(line)
    return list(reversed(kept))


def format_brought_back(answer: str, question: str | None = None, note: str | None = None) -> str:
    """Format a side-chat answer as a clean message for the main chat."""
    parts: list[str] = []
    if note:
        parts.append(note)
    if question:
        quoted = "\n".join(f"> {line}" for line in question.splitlines())
        parts.append(f"From side chat:\n{quoted}\n\n{answer}")
    else:
        parts.append(f"From side chat:\n\n{answer}")
    return "\n\n".join(parts)


class _ReadOnlyHandler:
    """A side chat's approvals: what the engine asks about is refused. Reading inside the
    chat's folders never asks."""

    async def decide(self, request: PermissionRequest) -> PermissionDecision:
        return PermissionDecision(
            "deny", "A side chat only reads files in this chat's folders; it cannot do this."
        )

    async def ask(self, request: QuestionRequest) -> QuestionAnswer:
        return QuestionAnswer(None, "Side chats answer directly without interactive prompts.")

    async def review_plan(self, request: PlanRequest) -> PlanDecision:
        return PlanDecision(approved=False, message="Answer directly without plan mode.")


class _StreamingSink(ReplySink):
    """Collects a side-chat turn's reply and fans out ephemeral text deltas."""

    def __init__(self, entry: "_SideChatEntry", bus: EventBus) -> None:
        super().__init__()
        self._entry = entry
        self._bus = bus
        self._delta_seen = False

    def reset(self) -> None:
        self.reply = ""
        self.first_reply = None
        self._delta_seen = False
        self.done = asyncio.get_running_loop().create_future()

    async def message(self, blocks: list[MessageBlock], parent_tool_use_id: str | None) -> None:
        if parent_tool_use_id is not None:
            return
        before = len(self.reply)
        await super().message(blocks, parent_tool_use_id)
        if not self._delta_seen and len(self.reply) > before:
            chunk = self.reply[before:]
            self._entry.streaming_text += chunk
            await self._bus.publish_ephemeral(
                types.SIDE_CHAT_DELTA, {"text": chunk}, self._entry.session_id
            )

    async def text_delta(self, text: str) -> None:
        await super().text_delta(text)
        if not text:
            return
        self._delta_seen = True
        self._entry.streaming_text += text
        await self._bus.publish_ephemeral(
            types.SIDE_CHAT_DELTA, {"text": text}, self._entry.session_id
        )


@dataclass
class _SideChatEntry:
    session_id: str
    messages: list[SideChatMessage] = field(default_factory=list[SideChatMessage])
    state: SideChatState = "idle"
    streaming_text: str = ""
    error: str | None = None
    run: AgentRun | None = None
    run_provider: str | None = None
    run_model: str | None = None
    run_cwd: Path | None = None
    run_account: str | None = None
    sink: _StreamingSink | None = None
    synced_event_id: int = 0
    task: asyncio.Task[None] | None = None
    idle_handle: asyncio.TimerHandle | None = None
    expire_handle: asyncio.TimerHandle | None = None
    unread: bool = False
    # Stop was pressed: the turn ends as an answer cut short, not an error.
    stopping: bool = False

    def view(self) -> SideChatView:
        return SideChatView(
            session_id=self.session_id,
            state=self.state,
            messages=[m.model_copy() for m in self.messages],
            streaming_text=self.streaming_text,
            error=self.error,
            unread=self.unread,
        )

    def cancel_idle(self) -> None:
        for handle in (self.idle_handle, self.expire_handle):
            if handle is not None:
                handle.cancel()
        self.idle_handle = None
        self.expire_handle = None


class SideChatManager:
    """In-memory manager for per-session side chats (B177.8)."""

    def __init__(
        self,
        sessions: SessionManager,
        bus: EventBus,
        clock: Clock,
        local: LocalSource | None = None,
        idle_close: timedelta = _IDLE_CLOSE,
        expire: timedelta = _EXPIRE,
        usage: Usage | None = None,
        project_folder: ProjectFolder = lambda _repo: None,
        stop_wait: timedelta = STOP_WAIT,
    ) -> None:
        """`usage` counts each answer's tokens to its chat, as a turn's; `project_folder`
        is the project's own folder, which a worktree chat's side chat may read too.
        """
        self._sessions = sessions
        self._bus = bus
        self._clock = clock
        self._local = local
        self._idle_close = idle_close
        self._expire = expire
        self._usage = usage
        self._project_folder = project_folder
        self._stop_wait = stop_wait
        self._entries: dict[str, _SideChatEntry] = {}

    async def state_changed(self, session: Session) -> None:
        """A chat closed any way (its close button, a merge, a pixie's end): its side chat
        goes with it."""
        if session.state is SessionState.CLOSED:
            await self.discard(session.id)

    async def purged(self, session_id: str) -> None:
        await self.discard(session_id)

    async def mark_read(self, session_id: str) -> SideChatView | None:
        """The side chat is open where the user can see it: its answers are read."""
        await self._sessions.get(session_id)
        entry = self._entries.get(session_id)
        if entry is None:
            return None
        if entry.unread:
            entry.unread = False
            await self._announce(entry)
        return self._view(entry)

    async def get(self, session_id: str) -> SideChatView | None:
        await self._sessions.get(session_id)
        entry = self._entries.get(session_id)
        return None if entry is None else self._view(entry)

    def streamed(self, session_id: str) -> list[tuple[str, dict[str, JsonValue]]]:
        """The side chat whole while it answers, for a client that missed some of its text:
        `side_chat.updated` replaces what a client has (B177.8.14)."""
        entry = self._entries.get(session_id)
        if entry is None or not entry.streaming_text:
            return []
        return [(types.SIDE_CHAT_UPDATED, {"side_chat": entry.view().model_dump(mode="json")})]

    def _view(self, entry: _SideChatEntry) -> SideChatView:
        """What a request answers. Text waiting to go out joined goes first: the view has it
        already, so a client adding it afterwards would show it twice."""
        self._bus.send_waiting()
        return entry.view()

    async def send(self, session_id: str, text: str) -> SideChatView:
        session = await self._sessions.get(session_id)
        if session.state is SessionState.CLOSED:
            msg = "Cannot open a side chat on a closed chat."
            raise SessionClosedError(msg)
        self._sessions.engines.of(session).require("side_chat")
        cwd = session.cwd
        if cwd is None or not cwd.is_dir():
            msg = f"the working directory {cwd} does not exist"
            raise NoWorkspaceError(msg)

        entry = self._entries.get(session_id)
        if entry is None:
            entry = _SideChatEntry(session_id=session_id)
            self._entries[session_id] = entry
        if entry.state == "running":
            msg = "A side question is already running for this chat."
            raise SideChatBusyError(msg)

        entry.cancel_idle()
        prior = list(entry.messages)
        user_msg = SideChatMessage(
            id=uuid4().hex,
            role="user",
            text=text,
            created_at=self._clock.now(),
        )
        entry.messages.append(user_msg)
        entry.state = "running"
        entry.streaming_text = ""
        entry.error = None
        entry.stopping = False
        await self._announce(entry)

        entry.task = asyncio.create_task(self._run_turn(entry, session, cwd, text, prior))
        return self._view(entry)

    async def stop(self, session_id: str) -> SideChatView:
        await self._sessions.get(session_id)
        entry = self._entries.get(session_id)
        if entry is None:
            return SideChatView(session_id=session_id, state="idle", messages=[])
        await self._interrupt_entry(entry)
        return self._view(entry)

    async def bring_back(self, session_id: str, body: SideChatBringBack) -> SendResult:
        await self._sessions.get(session_id)
        entry = self._entries.get(session_id)
        if entry is None:
            msg = "There is no side chat open for this chat."
            raise SideChatEmptyError(msg)

        target_index: int | None = None
        if body.message_id is not None:
            for idx, msg_item in enumerate(entry.messages):
                if msg_item.id == body.message_id and msg_item.role == "assistant":
                    target_index = idx
                    break
        else:
            for idx in range(len(entry.messages) - 1, -1, -1):
                if entry.messages[idx].role == "assistant":
                    target_index = idx
                    break

        if target_index is None:
            msg = "There is no side-chat answer to bring back."
            raise SideChatEmptyError(msg)

        answer = entry.messages[target_index]
        question: str | None = None
        if target_index > 0 and entry.messages[target_index - 1].role == "user":
            question = entry.messages[target_index - 1].text

        formatted = format_brought_back(answer.text, question=question, note=body.note)
        result = await self._sessions.send(session_id, formatted, [])

        if body.close:
            await self.discard(session_id)
        else:
            answer.brought_back = True
            await self._announce(entry)
        return result

    async def close(self, session_id: str) -> None:
        await self._sessions.get(session_id)
        await self.discard(session_id)

    async def discard(self, session_id: str) -> None:
        """Close and clear a session's side chat, ignoring if none exists."""
        entry = self._entries.pop(session_id, None)
        if entry is None:
            return
        entry.cancel_idle()
        await self._stop_task(entry)
        await self._close_run(entry)
        await self._bus.publish_ephemeral(
            types.SIDE_CHAT_CLOSED, {"session_id": session_id}, session_id
        )

    async def shutdown(self) -> None:
        for session_id in list(self._entries):
            await self.discard(session_id)

    async def _run_turn(
        self,
        entry: _SideChatEntry,
        session: Session,
        cwd: Path,
        question: str,
        prior: list[SideChatMessage],
    ) -> None:
        try:
            fresh_run = await self._ensure_run(entry, session, cwd)
            if fresh_run:
                main_events = await self._newest_said(session.id, 0, MAX_CHARS)
                prompt = build_side_chat_prompt(
                    session,
                    main_events,
                    question,
                    prior_side_messages=prior,
                    incremental_only=False,
                )
            else:
                main_events = await self._newest_said(
                    session.id, entry.synced_event_id, MAX_CHARS // 2
                )
                prompt = build_side_chat_prompt(
                    session,
                    main_events,
                    question,
                    incremental_only=True,
                )
            if main_events:
                last_id = main_events[-1].id
                if last_id is not None:
                    entry.synced_event_id = max(entry.synced_event_id, last_id)

            assert entry.run is not None  # noqa: S101
            assert entry.sink is not None  # noqa: S101
            sink = entry.sink
            sink.reset()

            await entry.run.send(UserInput(text=prompt))
            info = await sink.done
            await self._count(entry.session_id, info, entry.run_account)

            if info.is_error and not entry.stopping:
                entry.state = "error"
                entry.error = "; ".join(info.errors) or "The side chat could not answer."
                entry.streaming_text = ""
            else:
                self._keep_answer(entry, sink.reply or entry.streaming_text)
        except asyncio.CancelledError:
            self._keep_answer(entry, entry.streaming_text)
            await self._close_run(entry)
            raise
        except Exception as error:
            logger.warning("side chat turn failed for session %s: %s", entry.session_id, error)
            entry.state = "error"
            entry.error = str(error) or type(error).__name__
            entry.streaming_text = ""
            await self._close_run(entry)
        finally:
            if entry.task is asyncio.current_task():
                entry.task = None
            if self._entries.get(entry.session_id) is entry:
                await self._announce(entry)
                self._schedule_idle(entry)

    async def _newest_said(self, session_id: str, after_id: int, max_chars: int) -> list[Event]:
        """The main chat's messages after `after_id`, oldest first: only the newest pages that
        fill `max_chars` of transcript, as a long chat has thousands more (B177.8.14)."""
        pages: list[list[Event]] = []
        before_id = AFTER_EVERY_EVENT
        size = 0
        while size <= max_chars:
            page = await self._bus.session_events(
                session_id, after_id, before_id, _PAGE, SAID_TYPES
            )
            pages.append(page)
            if len(page) < _PAGE or page[0].id is None:
                break
            before_id = page[0].id
            size += sum(len(entry) for event in page if (entry := said(event)))
        return [event for page in reversed(pages) for event in page]

    def _keep_answer(self, entry: _SideChatEntry, text: str) -> None:
        reply = text.strip()
        if reply:
            entry.messages.append(
                SideChatMessage(
                    id=uuid4().hex, role="assistant", text=reply, created_at=self._clock.now()
                )
            )
            entry.unread = True
        entry.state = "idle"
        entry.streaming_text = ""
        entry.error = None
        entry.stopping = False

    async def _count(self, session_id: str, info: ResultInfo, account_id: str | None) -> None:
        if self._usage is not None:
            with contextlib.suppress(Exception):
                await self._usage(session_id, info.tokens, info.model, account_id)

    async def _effort(self, session: Session) -> Effort | None:
        """Low where the chat's model takes a thinking level, else none."""
        engine = self._sessions.engines.of(session)
        with contextlib.suppress(Exception):
            option = await engine.find(session.model)
            if option is not None and SIDE_EFFORT in option.effort_levels:
                return SIDE_EFFORT
        return None

    def _read_roots(self, session: Session, cwd: Path) -> tuple[Path, ...]:
        project = self._project_folder(session.repo)
        return (cwd,) if project is None or project == cwd else (cwd, project)

    async def _ensure_run(self, entry: _SideChatEntry, session: Session, cwd: Path) -> bool:
        """Return True if a fresh engine run was opened, False if reusing an existing run."""
        if (
            entry.run is not None
            and entry.run_provider == session.provider
            and entry.run_model == session.model
            and entry.run_cwd == cwd
        ):
            return False

        await self._close_run(entry)
        engine = self._sessions.engines.of(session)
        local_run: LocalRun | None = None
        if is_local(session.model) and self._local is not None:
            await self._local.require_running(session.model)
            local_run = await self._local.run_for(session.model)
        account = None if local_run is not None else await engine.prepare_account()
        roots = self._read_roots(session, cwd)
        spec = SessionSpec(
            cwd=cwd,
            permission_mode="default",
            model=local_run.model if local_run is not None else session.model,
            effort=await self._effort(session) if local_run is None else None,
            extra_dirs=roots[1:],
            system_prompt_append=SIDE_CHAT_SYSTEM_PROMPT,
            disallowed_tools=_NO_TOOLS,
            guard_git=True,
            guard_subagents=True,
            guard_worktrees=True,
            account=account,
            local=local_run,
            keep_history=False,
            read_roots=roots,
        )
        sink = _StreamingSink(entry, self._bus)
        entry.run = await engine.provider.open(spec, _ReadOnlyHandler(), sink)
        entry.sink = sink
        entry.run_provider = session.provider
        entry.run_model = session.model
        entry.run_cwd = cwd
        entry.run_account = None if account is None else account.id
        entry.synced_event_id = 0
        return True

    async def _interrupt_entry(self, entry: _SideChatEntry) -> None:
        """Stop ends the answer, keeping what it wrote, and the engine stays open for the
        next question; one that does not end the turn in time is closed."""
        task = entry.task
        if task is None or task.done():
            return
        entry.stopping = True
        if entry.run is not None:
            with contextlib.suppress(Exception):
                await entry.run.interrupt()
        done, _ = await asyncio.wait({task}, timeout=self._stop_wait.total_seconds())
        if not done:
            await self._stop_task(entry)

    async def _stop_task(self, entry: _SideChatEntry) -> None:
        task = entry.task
        if task is not None and not task.done():
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task
        entry.task = None

    async def _close_run(self, entry: _SideChatEntry) -> None:
        run, entry.run = entry.run, None
        entry.sink = None
        entry.run_provider = None
        entry.run_model = None
        entry.run_cwd = None
        if run is not None:
            with contextlib.suppress(Exception):
                await run.close()

    def _schedule_idle(self, entry: _SideChatEntry) -> None:
        """An idle side chat's engine closes after a while; the side chat itself goes later."""
        entry.cancel_idle()
        if entry.state == "running":
            return
        loop = asyncio.get_running_loop()
        if entry.run is not None:
            entry.idle_handle = loop.call_later(
                self._idle_close.total_seconds(),
                lambda: asyncio.create_task(self._close_idle(entry)),
            )
        entry.expire_handle = loop.call_later(
            self._expire.total_seconds(),
            lambda: asyncio.create_task(self._expire_entry(entry)),
        )

    async def _expire_entry(self, entry: _SideChatEntry) -> None:
        entry.expire_handle = None
        if self._entries.get(entry.session_id) is entry and entry.state != "running":
            await self.discard(entry.session_id)

    async def _close_idle(self, entry: _SideChatEntry) -> None:
        entry.idle_handle = None
        if entry.state != "running":
            await self._close_run(entry)

    async def _announce(self, entry: _SideChatEntry) -> None:
        await self._bus.publish_ephemeral(
            types.SIDE_CHAT_UPDATED,
            {"side_chat": entry.view().model_dump(mode="json")},
            entry.session_id,
        )
