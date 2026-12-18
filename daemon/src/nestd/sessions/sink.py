"""Turns what a running agent reports into session events and turn boundaries.

The agent's run calls the sink from its reader; an error raised back would end the run as
if the agent had crashed, so each step is isolated and only logged (D048).
"""

from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Literal, Protocol

from pydantic import JsonValue

from nestd.attachments.store import AttachmentStore
from nestd.config.models import PermissionMode
from nestd.events import types
from nestd.events.bus import EventBus
from nestd.providers.base import (
    AgentTask,
    CommandCatalog,
    EngineDetails,
    HookOutput,
    LimitHit,
    McpServer,
    MessageBlock,
    NoticeKind,
    PlanStep,
    ResultInfo,
    TokenUsage,
    ToolUseBlock,
    UsageInfo,
)
from nestd.sessions.bookkeeping import isolated, isolated_or
from nestd.sessions.hooks import SessionHooks
from nestd.sessions.live import LiveSession
from nestd.sessions.result_images import keep_images
from nestd.sessions.store import SessionStore
from nestd.sessions.subagents import CallBridge, PixieCalls
from nestd.usage.publish import publish_usage

# A turn that ended without failing, whatever its result says: it made way for the next
# message (Send now, or Claude Code ending it holding that message), the user stopped it,
# or the usage limit cut it off and paused the chat (B78). The result event carries the
# mark as `true`, and clients show no error for it (B59).
type TurnEnd = Literal["handoff", "stopped", "limit"]


class TurnEvents(Protocol):
    async def agent_active(self, live: LiveSession) -> None:
        """The agent produced output; starts a turn if none is in progress."""
        ...

    async def how_ended(self, live: LiveSession, info: ResultInfo) -> TurnEnd | None:
        """Why the turn ended when that was no failure, whatever its result says (B59)."""
        ...

    async def turn_finished(
        self, live: LiveSession, error: str | None, end: TurnEnd | None
    ) -> None:
        """The turn's result arrived; `error` says why the engine ended it with an error,
        and `end` why it was no failure, as `how_ended` said.
        """
        ...

    async def run_stopped(self, live: LiveSession, error: str) -> None: ...

    async def background_tasks(self, live: LiveSession, running: int) -> None: ...

    async def suggestion(self, live: LiveSession, text: str) -> None:
        """The engine guessed the user's next message after a turn (B179)."""
        ...

    async def permission_mode(self, live: LiveSession, mode: PermissionMode) -> None:
        """The engine reported its permission mode."""
        ...

    async def checkpoint(self, live: LiveSession, checkpoint_id: str) -> None:
        """The engine took the user message last given, under this checkpoint id."""
        ...

    async def message_taken(self, live: LiveSession, message_id: str, checkpoint_id: str) -> None:
        """The engine read a message written into the turn (B59)."""
        ...

    async def folder_changed(self, live: LiveSession, folder: Path, *, removed: bool) -> None:
        """The agent moved to `folder` with an engine tool of its own."""
        ...


class SessionSink:
    def __init__(
        self,
        live: LiveSession,
        bus: EventBus,
        store: SessionStore,
        turns: TurnEvents,
        hooks: SessionHooks,
        provider_session_id: str | None,
        forking: str | None = None,
        attachments: AttachmentStore | None = None,
        calls: PixieCalls | None = None,
        active_account: Callable[[], str | None] | None = None,
        local_usage: Callable[[TokenUsage], Awaitable[None]] | None = None,
        bridge: CallBridge | None = None,
    ) -> None:
        """`forking` is the engine session the run cuts into a new one (B59): the cut is
        done once the run reports another session id. `attachments` keeps the images of
        tool results (B59); without it they are left out. `calls` records the pixies the
        run's agents call (B46, B70). `active_account` names the engine's account in use
        now (B98): usage windows of a run on another one are not announced as the
        engine's. `local_usage` records a local model's tokens for today (B106).
        `bridge` follows the run's call_pixie calls and shows a called pixie's work under
        its call in the caller (B112).
        """
        self._bridge = bridge
        self._local_usage = local_usage
        self._active_account = active_account
        self._calls = calls
        self._forking = forking
        self._attachments = attachments
        self._live = live
        self._session_id = live.session_id
        self._bus = bus
        self._store = store
        self._turns = turns
        self._hooks = hooks
        self._provider_session_id = provider_session_id
        # An API retry was noted in this turn; later ones are not (BUG-44).
        self._retry_noted = False

    async def message(self, blocks: list[MessageBlock], parent_tool_use_id: str | None) -> None:
        await self._isolated("starting a turn", self._turns.agent_active(self._live))
        if any(isinstance(block, ToolUseBlock) for block in blocks):
            self._live.worked = True
        if parent_tool_use_id is None:
            self._live.streamed = ""
            self._live.thought = ""
        else:
            self._live.agents_streamed.pop(parent_tool_use_id, None)
        if self._attachments is not None:
            await self._isolated(
                "the tool result images",
                keep_images(blocks, self._attachments, self._session_id),
            )
        stored = await isolated_or(
            "the message event",
            self._session_id,
            self._bus.publish(
                types.SESSION_MESSAGE,
                {
                    "blocks": [block.model_dump(mode="json") for block in blocks],
                    "parent_tool_use_id": parent_tool_use_id,
                },
                self._session_id,
            ),
            None,
        )
        if self._calls is not None:
            await self._isolated(
                "the pixie calls",
                self._calls.message(
                    self._session_id, self._live.run_agents, blocks, parent_tool_use_id
                ),
            )
        fresh = {} if stored is None or stored.id is None else {stored.id: blocks}
        await self._isolated("the message hooks", self._hooks.message(self._session_id, fresh))
        if self._bridge is not None:
            await self._isolated(
                "the called pixies",
                self._bridge.message(self._session_id, blocks, parent_tool_use_id),
            )

    async def text_delta(self, text: str) -> None:
        await self._isolated("starting a turn", self._turns.agent_active(self._live))
        # Kept before it goes out, so a client's catch-up never lacks it (B177.8.2).
        self._live.streamed += text
        await self._isolated(
            "the text event",
            self._bus.publish_ephemeral(types.SESSION_DELTA, {"text": text}, self._session_id),
        )
        await self._relay(types.SESSION_DELTA, {"text": text})

    async def thinking(self, active: bool) -> None:
        await self._isolated("starting a turn", self._turns.agent_active(self._live))
        self._live.thought = ""
        await self._isolated(
            "the thinking event",
            self._bus.publish_ephemeral(
                types.SESSION_THINKING, {"active": active}, self._session_id
            ),
        )

    async def thinking_delta(self, text: str, parent_tool_use_id: str | None) -> None:
        await self._delta(types.SESSION_THINKING_DELTA, text, parent_tool_use_id)

    async def subagent_delta(self, text: str, parent_tool_use_id: str) -> None:
        await self._delta(types.SESSION_SUBAGENT_DELTA, text, parent_tool_use_id)

    async def _delta(self, event_type: str, text: str, parent_tool_use_id: str | None) -> None:
        await self._isolated("starting a turn", self._turns.agent_active(self._live))
        # Kept before it goes out, as the reply's text is.
        if parent_tool_use_id is None:
            if event_type == types.SESSION_THINKING_DELTA:
                self._live.thought += text
        elif event_type == types.SESSION_SUBAGENT_DELTA:
            streamed = self._live.agents_streamed
            streamed[parent_tool_use_id] = streamed.get(parent_tool_use_id, "") + text
        payload: dict[str, JsonValue] = {"text": text, "parent_tool_use_id": parent_tool_use_id}
        await self._isolated(
            "the text event",
            self._bus.publish_ephemeral(event_type, payload, self._session_id),
        )
        await self._relay(event_type, payload)

    async def hook(self, output: HookOutput) -> None:
        # Not agent output: SessionStart and Stop hooks speak outside a turn.
        await self._isolated(
            "the hook event",
            self._bus.publish(types.SESSION_HOOK, output.model_dump(mode="json"), self._session_id),
        )

    async def result(self, info: ResultInfo) -> None:
        self._retry_noted = False
        self._live.streamed = ""
        self._live.thought = ""
        self._live.agents_streamed = {}
        end: TurnEnd | None = await isolated_or(
            "how the turn ended", self._session_id, self._turns.how_ended(self._live, info), None
        )
        payload = info.model_dump(mode="json")
        if end is not None:
            payload[end] = True
        await self._isolated(
            "the result event", self._bus.publish(types.SESSION_RESULT, payload, self._session_id)
        )
        if self._local_usage is not None:
            await self._isolated("the local usage", self._local_usage(info.tokens))
        # A called pixie's tokens are its caller's, as a subagent's are (B112).
        if not await self._caller_counts(info):
            await self._isolated(
                "the turn result hooks",
                self._hooks.turn_result(self._session_id, info, self._live.run_account),
            )
        await self._isolated(
            "ending the turn",
            self._turns.turn_finished(self._live, _error(info), end),
        )

    async def usage(self, info: UsageInfo) -> None:
        account = self._live.run_account
        if account is None or self._active_account is None or account == self._active_account():
            await self._isolated("the usage event", publish_usage(self._bus, info))
        await self._isolated("the usage hooks", self._hooks.usage(info, account))

    async def subagent_usage(
        self, message_id: str, tokens: TokenUsage, model: str | None = None
    ) -> None:
        # Not a turn's start: a background subagent can report after the turn ended.
        await self._isolated(
            "the subagent usage hooks",
            self._hooks.subagent_usage(
                self._session_id, message_id, tokens, model, self._live.run_account
            ),
        )

    async def limit_hit(self, hit: LimitHit) -> None:
        # Kept for the turn's end, which pauses the chat (B78).
        self._live.limit_hit = hit.merged(self._live.limit_hit)

    async def connectors(self, servers: list[McpServer]) -> None:
        await self._isolated(
            "the connector report", self._hooks.connectors_reported(self._session_id, servers)
        )

    async def commands(self, catalog: CommandCatalog) -> None:
        await self._isolated(
            "the command report", self._hooks.commands_reported(self._session_id, catalog)
        )

    async def engine_details(self, details: EngineDetails) -> None:
        await self._isolated("the engine report", self._hooks.engine_reported(details))

    async def provider_session_id(self, session_id: str) -> None:
        if session_id != self._provider_session_id:
            earlier, self._provider_session_id = self._provider_session_id, session_id
            await self._isolated(
                "storing the agent's session id", self._store_provider_session(session_id, earlier)
            )

    async def _store_provider_session(self, session_id: str, earlier: str | None) -> None:
        # A cleared conversation (/clear) continues under a new id; the earlier one, and
        # its transcript, stay this session's (BUG-41).
        if earlier is not None:
            await self._store.keep_earlier_provider_session(self._session_id, earlier)
        changes: dict[str, object] = {"provider_session_id": session_id}
        if self._forking is not None and session_id != self._forking:
            self._forking = None
            changes |= {"fork_from": None, "fork_at": None, "fork_drops": None}
        await self._store.update(self._session_id, **changes)

    async def notice(self, kind: NoticeKind, text: str) -> None:
        if kind == "api_retry":
            if self._retry_noted:
                return
            self._retry_noted = True
        await self._isolated(
            "the notice event",
            self._bus.publish(types.SESSION_NOTICE, {"kind": kind, "text": text}, self._session_id),
        )

    async def permission_mode(self, mode: PermissionMode) -> None:
        await self._isolated("the mode change", self._turns.permission_mode(self._live, mode))

    async def checkpoint(self, checkpoint_id: str) -> None:
        await self._isolated(
            "the message checkpoint", self._turns.checkpoint(self._live, checkpoint_id)
        )

    async def folder_changed(self, folder: Path, *, removed: bool) -> None:
        await self._isolated(
            "the agent's move", self._turns.folder_changed(self._live, folder, removed=removed)
        )

    async def message_taken(self, message_id: str, checkpoint_id: str) -> None:
        await self._isolated(
            "the message read in the turn",
            self._turns.message_taken(self._live, message_id, checkpoint_id),
        )

    async def suggestion(self, text: str) -> None:
        await self._isolated("the suggested reply", self._turns.suggestion(self._live, text))

    async def background_tasks(self, running: int) -> None:
        await self._isolated(
            "the background task count", self._turns.background_tasks(self._live, running)
        )

    async def task(self, update: AgentTask) -> None:
        # Not agent output: a background task can finish while the session is idle.
        payload = update.model_dump(mode="json")
        await self._isolated(
            "the task event",
            self._bus.publish(types.SESSION_AGENT_TASK, payload, self._session_id),
        )
        await self._relay(types.SESSION_AGENT_TASK, payload)
        if self._calls is not None:
            await self._isolated(
                "the pixie calls", self._calls.task(self._session_id, self._live.run_agents, update)
            )
        await self._isolated("the message hooks", self._hooks.message(self._session_id))

    async def plan(self, steps: list[PlanStep], parent_tool_use_id: str | None) -> None:
        """An engine's own plan, as Claude's TaskCreate and TaskUpdate feed the task list
        and Goals (B112).
        """
        await self._isolated("starting a turn", self._turns.agent_active(self._live))
        payload: dict[str, JsonValue] = {
            "steps": [step.model_dump(mode="json") for step in steps],
            "parent_tool_use_id": parent_tool_use_id,
        }
        await self._isolated(
            "the plan event", self._bus.publish(types.SESSION_PLAN, payload, self._session_id)
        )
        await self._isolated("the message hooks", self._hooks.message(self._session_id))
        await self._relay(types.SESSION_PLAN, payload)

    async def _relay(self, event_type: str, payload: dict[str, JsonValue]) -> None:
        if self._bridge is not None:
            await self._isolated(
                "the called pixie's work",
                self._bridge.relay(self._session_id, event_type, payload),
            )

    async def _caller_counts(self, info: ResultInfo) -> bool:
        if self._bridge is None:
            return False
        return await isolated_or(
            "the called pixie's usage",
            self._session_id,
            self._bridge.turn_tokens(
                self._session_id, info.tokens, info.model, self._live.run_account
            ),
            False,
        )

    async def stopped(self, error: str) -> None:
        await self._isolated("the run's end", self._turns.run_stopped(self._live, error))

    async def _isolated(self, kind: str, work: Awaitable[object]) -> None:
        await isolated(kind, self._session_id, work)


def _error(info: ResultInfo) -> str | None:
    """Why an error result ended the turn: the engine's first error, else its subtype."""
    if not info.is_error:
        return None
    return info.errors[0] if info.errors else info.subtype
