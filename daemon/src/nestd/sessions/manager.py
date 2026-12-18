"""Session lifecycle commands: create, send, interrupt, update, close, purge.

Each session has at most one background task (setup plus the first turn, or a later turn),
so turns are serialized: a message sent while one runs goes into that turn when the agent
can take it (B59), else it is queued and starts the next turn once this one ends (D032).
"""

import asyncio
import logging
from collections.abc import AsyncGenerator, Awaitable, Callable, Collection, Sequence
from contextlib import asynccontextmanager, suppress
from datetime import timedelta
from pathlib import Path

from pydantic import JsonValue, TypeAdapter

from nestd.approvals.models import BLOCKING, USER_ONLY, ApprovalKind
from nestd.approvals.queue import ApprovalQueue
from nestd.attachments.store import Attachment, AttachmentStore
from nestd.autopilot.models import Autopilot, AutopilotBudget, SetAutopilot
from nestd.autopilot.runner import AutopilotRunner
from nestd.claude_sessions.errors import ChatOpenElsewhereError
from nestd.claude_sessions.leftovers import end_leftovers
from nestd.claude_sessions.live import LiveChats
from nestd.clock import Clock
from nestd.config.models import (
    AgentDefaults,
    Effort,
    PermissionMode,
    RepoConfig,
    SandboxDefault,
    SessionMode,
)
from nestd.engine.models import closest_effort
from nestd.engine.service import effort_problem, mode_problem
from nestd.errors import InvalidInputError, NestError
from nestd.events import types
from nestd.events.bus import EventBus
from nestd.gitops.runner import GitError
from nestd.issues.message import issue_message, issue_meta
from nestd.issues.models import Issue
from nestd.local.models import is_local
from nestd.platform.keep_awake import KeepAwake
from nestd.providers.base import AgentProvider, AgentTask, ApprovalHandler, MessageBlock
from nestd.prs.models import Stack
from nestd.prs.untrusted import one_line
from nestd.repos.service import RepoNotFoundError, RepoService, require_folder
from nestd.sessions import suggestions
from nestd.sessions.bookkeeping import isolated
from nestd.sessions.carry_on import CUT_OFF_AT, RESTART_RESUME, CarryOn
from nestd.sessions.checkpoints import FileCheckpoints
from nestd.sessions.engines import AccountSource, DefaultModel, Engine, Engines, ModelLookup
from nestd.sessions.errors import (
    CannotRewindError,
    NoAgentRunError,
    NotPausedError,
    NoTurnInProgressError,
    NoWorkspaceError,
    PixieChatError,
    PixieInTeamError,
    SessionBusyError,
    TaskNotFoundError,
)
from nestd.sessions.extras import NestToolsSource, RunExtrasSource
from nestd.sessions.files import FileIndex
from nestd.sessions.hooks import SessionHooks
from nestd.sessions.joining import Place, join_place, place_on_branch
from nestd.sessions.limits import ClearReason, LimitPauses
from nestd.sessions.live import BYPASS, LiveSession
from nestd.sessions.local import LocalSource, require, require_features
from nestd.sessions.models import (
    USER,
    ChatImport,
    CreateSession,
    ForkReply,
    NewSession,
    QueuedMessage,
    Restore,
    RewindReply,
    Sender,
    SendResult,
    Session,
    SessionState,
    UpdateSession,
    pixie_repo,
)
from nestd.sessions.moves import WorktreeMoves
from nestd.sessions.namer import NAME_WAITS, ChatNamer
from nestd.sessions.ports import PortsSource
from nestd.sessions.prompts import Choice, SessionPrompts
from nestd.sessions.queue import MessageQueue
from nestd.sessions.reply_guess import ReplyGuesser
from nestd.sessions.rewinds import NO_CHECKPOINT, NO_PIXIE_RESTORE, Rewinds
from nestd.sessions.rules import (
    among,
    require_cwd,
    require_open,
    require_workspace,
    session_changes,
    worktree_of,
)
from nestd.sessions.states import StateWriter
from nestd.sessions.store import SessionStore
from nestd.sessions.subagents import (
    CallBridge,
    CallToolsSource,
    ChatAgents,
    ChatAgentsSource,
    PixieCalls,
)
from nestd.sessions.titles import short_title
from nestd.sessions.turns import TurnRunner
from nestd.sessions.updates import save_changes
from nestd.sessions.workspace import publish_workspace
from nestd.triggers.models import TriggerRef
from nestd.worktrees.manager import Worktree, WorktreeManager, issue_branch_name
from nestd.worktrees.setup import LinkResult

# Ask: a chat's mode when none is chosen or fits (B94); before B94 also what a session
# following Claude Code's own mode showed until the engine reported it.
DEFAULT_MODE: PermissionMode = "default"
AUTO: PermissionMode = "auto"
# The engine of the Claude Code chats Nest continues (D028); Codex's are `codex` (B113).
CLAUDE_CHATS = "claude"
# Claude's cheapest model, for Nest's own small calls (B171).
CLAUDE_SMALL_MODEL = "haiku"

# How often the daemon checks for chats whose usage limit pause is over (B78).
LIMIT_TICK = timedelta(seconds=5)
# What a chat paused at the usage limit is sent when it goes on with nothing queued (B78).
CONTINUE_TEXT = "Continue where you left off."
LIMIT_RESUME = Sender(origin="limit_resume")
AUTOPILOT = Sender(origin="autopilot")
AUTOPILOT_BACKGROUND = (
    "Autopilot cannot start while the agent's background tasks run. Stop the background "
    "tasks first, then turn Autopilot on."
)
# A called pixie's events that are shown live and never stored (B112).
_EPHEMERAL = frozenset(
    {types.SESSION_DELTA, types.SESSION_THINKING_DELTA, types.SESSION_SUBAGENT_DELTA}
)
_BLOCKS = TypeAdapter(list[MessageBlock])

logger = logging.getLogger(__name__)

# Reads an open issue of a project (B101).
type IssueFetch = Callable[[RepoConfig, int], Awaitable[Issue]]


class SessionManager:
    def __init__(
        self,
        *,
        store: SessionStore,
        bus: EventBus,
        repos: RepoService,
        worktrees: WorktreeManager,
        attachments: AttachmentStore,
        provider: AgentProvider,
        approvals: ApprovalQueue,
        hooks: SessionHooks,
        defaults: Callable[[], AgentDefaults],
        idle_close: timedelta,
        clock: Clock,
        live_chats: LiveChats,
        queue: MessageQueue,
        files: FileIndex | None = None,
        models: ModelLookup | None = None,
        default_model: DefaultModel | None = None,
        extras: RunExtrasSource | None = None,
        agents: ChatAgentsSource | None = None,
        calls: PixieCalls | None = None,
        nest_tools: NestToolsSource | None = None,
        call_tools: CallToolsSource | None = None,
        engines: Sequence[Engine] = (),
        accounts: AccountSource | None = None,
        issues: IssueFetch | None = None,
        local: LocalSource | None = None,
        ports: PortsSource | None = None,
        keep_awake: KeepAwake | None = None,
        weekly_used: Callable[[Session], Awaitable[float | None]] | None = None,
        names_dir: Path | None = None,
        name_waits: Sequence[float] = NAME_WAITS,
        can_push: Callable[[], bool] = lambda: False,
        suggest_replies: Callable[[], bool] = lambda: False,
        subagents_working: Callable[[str], Awaitable[bool]] | None = None,
    ) -> None:
        """`defaults` is read for each new session, so edits apply at once; `models`
        checks a new session's effort against its model (D038). `calls` follows the pixies
        a project chat calls (B46); `nest_tools` are the tools of every run (B79);
        `call_tools` call the pixies a run calls as sessions of their own (B91).
        `provider` and `models` are the default engine's; `engines` the others a chat
        can ask for, such as Codex (B91). `accounts` is the default engine's active
        account (B98). `issues` reads the issue a chat starts from (B101). `local` runs
        chats on local models (B106). `ports` tells a project chat's agent about its
        folder's ports and dev server (B108). `keep_awake` and `weekly_used` serve Autopilot
        (`AutopilotRunner`). `names_dir` is the empty folder of the small calls that name
        a chat on an engine with no names of its own, and `name_waits` how long the others
        are given (`ChatNamer`). `can_push` is whether the user lets pixies, subagents and
        Autopilot push (D160). `subagents_working` is whether a chat's subagents or called
        pixies work (B160). `suggest_replies` is whether engines suggest the user's next
        message (B179).
        """
        self._subagents_working = subagents_working
        self._local = local
        self._issues = issues
        self._engines = Engines(
            Engine(provider, models, default=default_model, small=_claude_small, accounts=accounts),
            engines,
        )
        self._queue = queue
        self._files = files or FileIndex(clock)
        self._clock = clock
        self._live_chats = live_chats
        self._store = store
        self._bus = bus
        self._repos = repos
        self._worktrees = worktrees
        self._attachments = attachments
        self._approvals = approvals
        self._defaults = defaults
        self._hooks = hooks
        self._states = StateWriter(store, bus, hooks)
        self.namer = ChatNamer(store, bus, self._engines, names_dir, name_waits)
        # Its small calls share the namer's empty folder (B179.1).
        self.guesser = ReplyGuesser(bus, self._engines, names_dir)
        self._limits = LimitPauses(store, bus, clock)
        self._limit_task: asyncio.Task[None] | None = None
        self.autopilot = AutopilotRunner(
            store,
            bus,
            approvals,
            clock,
            keep_awake,
            weekly_used or _no_usage,
            self._save_changes,
            can_push,
        )
        self.autopilot.host = self
        self._moves = WorktreeMoves(
            store=store,
            bus=bus,
            repos=repos,
            worktrees=worktrees,
            approvals=approvals,
            hooks=hooks,
            clock=clock,
            remove=self._remove_worktree,
            background=self.background_running,
            confirm=self._confirm_removal,
        )
        self._turns = TurnRunner(
            store=store,
            bus=bus,
            states=self._states,
            hooks=hooks,
            worktrees=worktrees,
            repos=repos,
            attachments=attachments,
            engines=self._engines,
            namer=self.namer,
            guesser=self.guesser,
            handler_for=self._handler_for,
            on_mode=self._engine_mode,
            idle_close=idle_close,
            queue=queue,
            clock=clock,
            limits=self._limits,
            moves=self._moves,
            autopilot=self.autopilot,
            extras=extras,
            agents=agents,
            calls=calls,
            nest_tools=nest_tools,
            call_tools=call_tools,
            local=local,
            ports=ports,
            can_push=can_push,
            suggest_replies=suggest_replies,
        )
        self._rewinds = Rewinds(
            store=store,
            bus=bus,
            engines=self._engines,
            turns=self._turns,
            hooks=hooks,
            repos=repos,
            worktrees=worktrees,
            attachments=attachments,
        )
        self.carry_on = CarryOn(
            store,
            bus,
            approvals,
            self._states,
            clock,
            send=lambda session_id, text, sender: self.send(session_id, text, [], sender=sender),
            set_mode=lambda session_id, mode: self.update(
                session_id, UpdateSession(permission_mode=mode)
            ),
        )
        self._live: dict[str, LiveSession] = {}
        # Set when the daemon stops its agents: no message starts a turn after that.
        self._stopping = False
        self._calls = calls
        self._bridge: CallBridge | None = None

    @property
    def engines(self) -> Engines:
        """The engines chats can run on (B91)."""
        return self._engines

    @property
    def stopping(self) -> bool:
        """Whether the daemon is stopping its agents."""
        return self._stopping

    def bridge(self, calls: CallBridge) -> None:
        """Follow the pixies runs call with call_pixie (B112), which needs the sessions."""
        self._bridge = calls
        self._turns.bridge = calls
        self._moves.bridge = calls

    async def agent_event(
        self,
        session_id: str,
        event_type: str,
        payload: dict[str, JsonValue],
        agents: ChatAgents,
    ) -> None:
        """An event of a pixie the session called, shown under its call as a subagent's
        own (B112): stored as the session's, its calls of pixies followed with the run's
        `agents`, and its tasks and agents tracked. Bookkeeping: a failure is only logged.
        """
        if event_type in _EPHEMERAL:
            await isolated(
                "the called pixie's text",
                session_id,
                self._bus.publish_ephemeral(event_type, payload, session_id),
            )
            return
        await isolated(
            "the called pixie's event",
            session_id,
            self._bus.publish(event_type, payload, session_id),
        )
        if self._calls is not None and event_type == types.SESSION_MESSAGE:
            parent = payload.get("parent_tool_use_id")
            blocks = _BLOCKS.validate_python(payload.get("blocks"))
            await isolated(
                "the pixie calls",
                session_id,
                self._calls.message(
                    session_id, agents, blocks, parent if isinstance(parent, str) else None
                ),
            )
        elif self._calls is not None and event_type == types.SESSION_AGENT_TASK:
            await isolated(
                "the pixie calls",
                session_id,
                self._calls.task(session_id, agents, AgentTask.model_validate(payload)),
            )
        await isolated("the message hooks", session_id, self._hooks.message(session_id))

    async def stop_call(self, session_id: str, reason: str) -> None:
        """Stop a called pixie's run, as stopping its call does (B112). Its session stays,
        so the next call of that pixie continues it; a usage limit pause ends.
        """
        await self._approvals.expire_run(session_id, reason)
        if await self._limits.clear(session_id, "stopped"):
            await self._states.set(session_id, SessionState.INTERRUPTED)
        await self._release(session_id, reason)

    async def called_stopped(self, caller: str, called: str) -> None:
        """A called pixie was stopped or failed: the worktree changes it recorded on its
        caller do not happen (B127).
        """
        await self._moves.called_stopped(caller, called)

    async def list_sessions(self, repo: str | None = None, archived: bool = False) -> list[Session]:
        return await self._store.list_sessions(repo, archived)

    async def worktree_bases(self, repo: str) -> dict[Path, str]:
        return await self._store.worktree_bases(repo)

    async def track_remote(self, repo: RepoConfig, remote: str, name: str) -> str:
        return await self._worktrees.track_remote(repo, remote, name)

    async def get(self, session_id: str) -> Session:
        return await self._store.get(session_id)

    async def find_by_provider_session(self, provider_session_id: str) -> Session | None:
        return await self._store.find_by_provider_session(provider_session_id)

    def busy(self, session_id: str) -> bool:
        """Whether a turn or the session's start is in progress in this process."""
        live = self._live.get(session_id)
        return live is not None and live.busy

    def streamed(self, session_id: str) -> list[tuple[str, dict[str, JsonValue]]]:
        """What the chat streams now, in this process, as deltas that replace a screen's
        own (B177.8.2): the main agent's text, its thinking, and each subagent's text."""
        live = self._live.get(session_id)
        if live is None:
            return []
        kept: list[tuple[str, dict[str, JsonValue]]] = []
        if live.streamed:
            kept.append((types.SESSION_DELTA, {"text": live.streamed, "replace": True}))
        if live.thought:
            thought: dict[str, JsonValue] = {
                "text": live.thought,
                "parent_tool_use_id": None,
                "replace": True,
            }
            kept.append((types.SESSION_THINKING_DELTA, thought))
        for parent, text in live.agents_streamed.items():
            if text:
                payload: dict[str, JsonValue] = {
                    "text": text,
                    "parent_tool_use_id": parent,
                    "replace": True,
                }
                kept.append((types.SESSION_SUBAGENT_DELTA, payload))
        return kept

    def suggestion(self, session_id: str) -> str | None:
        """The engine's suggested next message of the chat, in this process (B179)."""
        live = self._live.get(session_id)
        return None if live is None else live.suggestion

    def busy_count(self) -> int:
        """How many chats have a turn or a start in progress in this process."""
        return sum(1 for live in self._live.values() if live.busy)

    def has_run(self, session_id: str) -> bool:
        """Whether this process runs (or is starting, or still closing) the session's agent."""
        live = self._live.get(session_id)
        return live is not None and (
            live.run is not None or live.busy or not live.run_closed.is_set()
        )

    async def create(
        self,
        request: CreateSession,
        *,
        started_by_pixie: str | None = None,
        pixie_batch: str | None = None,
        started_by_trigger: TriggerRef | None = None,
        started_by_client: str | None = None,
        started_by_session: str | None = None,
    ) -> Session:
        """`started_by_pixie` marks a chat a pixie starts with its tools, in the batch of
        its turn; its prompt is shown as the pixie's. Such a chat needs a git repository,
        since it must work in its own worktree (B41). So does a chat a project's GitHub
        trigger starts (`started_by_trigger`, B148); both need the engine's git block.
        A chat an outside client starts (`started_by_client`, B151) may work in place or
        in a folder that is no repository, but in a repository it needs the git block too.
        So does a chat another chat starts with its start_chat tool (`started_by_session`,
        B177.8.1), with `pixie_batch` set until its report goes back to that chat.
        """
        unattended = started_by_pixie is not None or started_by_trigger is not None
        # Started by an agent the user watches: like an outside client's chat (B151).
        by_agent = started_by_client is not None or started_by_session is not None
        try:
            repo = await self._repos.current(request.repo)
        except RepoNotFoundError as error:
            raise InvalidInputError(str(error)) from error
        require_folder(repo)
        if unattended and not repo.git:
            msg = f"{repo.name} is not a git repository, so a chat cannot get its own worktree"
            raise InvalidInputError(msg)
        defaults = self._defaults()
        engine = (
            self._engines.named(request.provider)
            if request.provider is not None
            else await self._engines.listing(request.model, self._defaults_engine(defaults))
        )
        if unattended or (by_agent and repo.git):
            # Its git block is a promise the engine must keep (B107).
            engine.require("pixies")
        if not is_local(request.model):
            # First: asking whether it is ready also brings its model list (Codex).
            await engine.require_ready()
        # The defaults are their engine's; another engine starts on its own default model,
        # Medium (or the closest level) and Ask (B91, B94).
        own = engine is self._defaults_engine(defaults)
        model = request.model or (defaults.model if own else None) or await engine.default_model()
        if (
            is_local(model)
            and request.provider is None
            and model != (defaults.model if own else None)
        ):
            # A new local chat runs on the engine chosen for local chats (B106).
            engine = self._engines.by_name(await self._require_local().engine())
            own = engine is self._defaults_engine(defaults)
        if is_local(model):
            await self._require_local().require_running(model)
        effort = await self._effort(engine, model, request.effort, defaults.effort if own else None)
        permission_mode = request.permission_mode
        await self._require_mode(engine, model, permission_mode)
        # A default mode the model does not run in is dropped, as the effort default is.
        if permission_mode is None and not await self._mode_problem(
            engine, model, defaults.permission_mode
        ):
            permission_mode = defaults.permission_mode
        on_autopilot = request.autopilot is not None and request.autopilot.on
        place = await self._place(repo, request)
        issue = await self._issue(repo, request)
        joined = None if place is None else place.worktree
        # A plain folder has no worktrees or branches: its chats always work in place (D041).
        mode: SessionMode = (
            place.mode
            if place is not None
            else (
                request.mode
                or _autopilot_mode(request)
                or _repo_mode(repo)
                or defaults.default_mode
            )
            if repo.git
            else "in_place"
        )
        base_ref = (
            place.base_ref if place is not None else await self._worktree_start(repo, mode, request)
        )
        new = NewSession(
            repo=repo.name,
            title=request.title
            or (short_title(request.prompt) if issue is None else one_line(issue.title)[:200]),
            title_pending=request.title is None and issue is None,
            prompt=request.prompt if issue is None else issue_message(issue, request.prompt),
            mode=mode,
            cwd=joined.path if joined is not None else repo.path if mode == "in_place" else None,
            model=model,
            effort=effort,
            compact_at=_compact_at(engine, defaults.compact_at),
            sandbox=_sandbox(
                engine,
                request.sandbox,
                defaults.sandbox,
                alone=unattended or by_agent or on_autopilot,
            ),
            # Nest always passes the mode; Ask when none fits (B94).
            permission_mode=BYPASS if on_autopilot else permission_mode or DEFAULT_MODE,
            follows_claude_code_mode=False,
            provider=engine.name,
            base_ref=base_ref,
            started_by_pixie=started_by_pixie,
            pixie_batch=pixie_batch,
            issue=None if issue is None else issue.ref(),
            started_by_trigger=started_by_trigger,
            started_by_client=started_by_client,
            started_by_session=started_by_session,
            # A chat a pixie or a trigger starts stays in its worktree (B148). One another
            # chat or an outside client starts moves, so its called closer can remove its
            # worktree (D234).
            movable=not unattended,
        )
        await self._refuse_member_calls(new, request.prompt)
        attachments = await self._attachments.for_session(request.attachment_ids, None)
        await require_features(self._local, model, attachments)
        branch = request.branch if place is None else place.branch
        if issue is not None and mode == "worktree" and branch is None:
            # GitHub's own branch name for the issue (B101).
            branch = await self._worktrees.free_branch(
                repo, issue_branch_name(issue.number, issue.title)
            )
        session = await self._store.create(
            new, branch=branch, worktree_path=None if joined is None else joined.path
        )
        if mode == "worktree" and place is None and request.base is not None:
            session = await self._stack_on(session, request.base)
        if on_autopilot:
            assert request.autopilot is not None  # noqa: S101 (`on_autopilot` says so)
            session = await self.autopilot.start(
                session, request.autopilot, permission_mode or DEFAULT_MODE, announce=False
            )
        extra: dict[str, JsonValue] = {}
        if issue is not None:
            extra["issue"] = issue_meta(issue, request.prompt)
        if started_by_client is not None:
            extra["from_client"] = started_by_client
        if started_by_session is not None:
            extra["from_chat"] = started_by_session
        sender = Sender(from_pixie=started_by_pixie, extra=extra or None)
        await self._bus.publish(
            types.SESSION_CREATED, {"session": session.model_dump(mode="json")}, session.id
        )
        await self._bus.publish(
            types.SESSION_STATE, {"state": session.state, "error": None}, session.id
        )
        if joined is not None:
            # Nothing is linked or set up: the worktree's first chat had that done.
            await publish_workspace(self._bus, session.id, joined, LinkResult())
        live = self._live.setdefault(session.id, LiveSession(session.id))
        live.start(
            lambda: self._turns.guard(
                live, self._turns.start(live, session, repo, attachments, sender)
            )
        )
        return session

    async def _stack_on(self, session: Session, base: str) -> Session:
        """A new worktree chat starting from another open chat's branch is stacked on it:
        its pull request merges into that branch until that one's merges (B149).
        """
        parent = await self._store.chat_on_branch(session.repo, base)
        if parent is None or parent.id == session.id:
            return session
        return await self._store.set_quietly(
            session.id, stack=Stack(parent=parent.id, parent_branch=base)
        )

    async def _place(self, repo: RepoConfig, request: CreateSession) -> Place | None:
        """Where a new chat on an existing branch or worktree works (B96); None for any
        other chat.
        """
        if request.on_branch is None and request.worktree_path is None:
            return None
        if request.on_branch is not None:
            if not repo.git:
                msg = f"{repo.name} is not a git repository, so it has no branches"
                raise InvalidInputError(msg)
            if (
                request.branch is not None
                or request.base is not None
                or request.worktree_path is not None
                or request.mode == "in_place"
            ):
                msg = "a chat on a branch takes no branch, base, worktree_path or in-place mode"
                raise InvalidInputError(msg)
            return await place_on_branch(
                repo, request.on_branch, await self._bases(repo), self._worktrees
            )
        assert request.worktree_path is not None  # noqa: S101 (checked above)
        if not repo.git:
            msg = f"{repo.name} is not a git repository, so it has no worktrees to join"
            raise InvalidInputError(msg)
        if request.branch is not None or request.base is not None or request.mode == "in_place":
            msg = "a chat joining a worktree takes no branch, base or in-place mode"
            raise InvalidInputError(msg)
        return await join_place(
            repo, request.worktree_path, await self._bases(repo), self._worktrees
        )

    async def _issue(self, repo: RepoConfig, request: CreateSession) -> Issue | None:
        """The open issue the chat starts from, read now; a failed read creates no chat."""
        if request.issue is None:
            return None
        if self._issues is None:
            msg = "this daemon cannot read GitHub issues"
            raise InvalidInputError(msg)
        return await self._issues(repo, request.issue)

    async def _bases(self, repo: RepoConfig) -> dict[Path, str]:
        return await self._store.worktree_bases(repo.name)

    async def _worktree_start(
        self, repo: RepoConfig, mode: SessionMode, request: CreateSession
    ) -> str | None:
        """The new session's base: HEAD for an in-place chat; for a worktree chat, the
        commit of the `base` branch asked for, else None until the worktree is created.
        Checks the branch name asked for (B55).
        """
        if mode == "in_place":
            if request.branch is not None or request.base is not None:
                msg = "a branch and a base are only for a new worktree chat"
                raise InvalidInputError(msg)
            return await self._worktrees.head(repo)
        if request.branch is not None:
            await self._worktrees.check_new_branch(repo, request.branch)
        if request.base is None:
            return None
        return await self._worktrees.branch_commit(repo, request.base)

    async def create_pixie_chat(
        self,
        *,
        pixie_id: str,
        cwd: Path,
        prompt: str,
        title: str,
        model: str | None,
        effort: Effort | None,
        permission_mode: PermissionMode,
        attachment_ids: list[str],
        sender: Sender = USER,
        compact_at: int | None = None,
        sandbox: bool | None = None,
        habit_run_id: str | None = None,
        provider: str | None = None,
        called_by: str | None = None,
        autopilot: AutopilotBudget | None = None,
    ) -> Session:
        """A pixie's chat: in place in its workdir, with no project, review or git (D072).
        Refused (422) when the model does not run in the pixie's mode, as for any chat.
        With `habit_run_id` it is the session of one run of the pixie's habit (B42); with
        `called_by`, the pixie called from that chat, in `cwd`, the caller's folder (B91).
        `provider` is the pixie's engine (None: the default), which must be ready (409).
        With `autopilot`, it starts on Autopilot. `sandbox` is the pixie's switch; None
        follows the setting, for which a pixie always works alone (B177.2).
        """
        engine = self._engines.default if provider is None else self._engines.by_name(provider)
        engine.require("pixies")
        await self._require_ready(engine, model)
        await self._require_mode(engine, model, permission_mode)
        attachments = await self._attachments.for_session(attachment_ids, None)
        await require_features(self._local, model, attachments)
        session = await self._store.create(
            NewSession(
                repo=pixie_repo(pixie_id),
                title=title,
                prompt=prompt,
                mode="in_place",
                cwd=cwd,
                model=model,
                effort=await self._effort(engine, model, effort, None),
                compact_at=_compact_at(engine, compact_at),
                sandbox=pixie_sandbox(engine, sandbox, self._defaults().sandbox),
                permission_mode=permission_mode if autopilot is None else BYPASS,
                provider=engine.name,
                pixie_id=pixie_id,
                habit_run_id=habit_run_id,
                called_by=called_by,
            )
        )
        if autopilot is not None:
            session = await self.autopilot.start(
                session, autopilot, permission_mode, announce=False
            )
        await self._bus.publish(
            types.SESSION_CREATED, {"session": session.model_dump(mode="json")}, session.id
        )
        await self._bus.publish(
            types.SESSION_STATE, {"state": session.state, "error": None}, session.id
        )
        live = self._live.setdefault(session.id, LiveSession(session.id))
        live.start(
            lambda: self._turns.guard(
                live, self._turns.start(live, session, None, attachments, sender)
            )
        )
        return session

    async def set_pixie_controls(self, session_id: str, controls: dict[str, object]) -> None:
        """Save a pixie's new title, model, effort or mode on its chat as they are, null
        included (back to the default), and apply them to the live run. The pixie service
        has checked them; a new effort opens a new run next turn (D072).
        """
        session = await self._store.get(session_id)
        changes = {
            name: value for name, value in controls.items() if getattr(session, name) != value
        }
        if not changes:
            return
        await self._save_changes(session_id, changes)
        live = self._live.get(session_id)
        if live is not None and {"model", "permission_mode"} & changes.keys():
            await self._turns.apply_controls(live)

    def refresh_run(self, session_id: str) -> None:
        """What a pixie chat's run is opened with changed: its next turn opens a fresh run.
        The run in use is left alone, so a turn in progress finishes as it began (D072).
        """
        live = self._live.get(session_id)
        if live is not None:
            live.rotate = True

    async def adopt(self, chat: ChatImport) -> Session:
        """Continue a Claude Code or Codex chat as an idle in-place session in the chat's
        own folder.

        Its history is copied into the session's events; the next message resumes the
        chat through the engine. Nest never removes that folder (no worktree is set).
        """
        try:
            repo = self._repos.get(chat.repo)
        except RepoNotFoundError as error:
            raise InvalidInputError(str(error)) from error
        require_folder(repo)
        if not await asyncio.to_thread(chat.cwd.is_dir):
            msg = f"the folder of this chat no longer exists: {chat.cwd}"
            raise NoWorkspaceError(msg)
        defaults = self._defaults()
        claude = chat.provider == CLAUDE_CHATS
        engine = self._engines.default if claude else self._engines.named(chat.provider)
        if not claude:
            # Also brings Codex's model list.
            await engine.require_ready()
        # The defaults apply when they are the engine's; else its own default model.
        own = engine is self._defaults_engine(defaults)
        listed = chat.model if await engine.find(chat.model) is not None else None
        model = listed or (defaults.model if own else None) or await engine.default_model()
        # Another engine's chat takes the default mode as a new chat on it does.
        mode = defaults.permission_mode if own or not claude else None
        if await self._mode_problem(engine, model, mode):
            mode = None
        created = await self._store.create(
            NewSession(
                repo=repo.name,
                title=chat.title,
                prompt=chat.prompt,
                mode="in_place",
                cwd=chat.cwd,
                model=model,
                effort=await self._effort(engine, model, None, defaults.effort if own else None),
                compact_at=_compact_at(engine, defaults.compact_at),
                sandbox=_sandbox(engine, None, defaults.sandbox, alone=False),
                permission_mode=mode or DEFAULT_MODE,
                follows_claude_code_mode=False,
                provider=engine.name,
                base_ref=await self._worktrees.head_at(chat.cwd),
                movable=True,
            )
        )
        session = await self._store.update(
            created.id,
            state=SessionState.IDLE,
            provider_session_id=chat.provider_session_id,
        )
        await self._bus.publish(
            types.SESSION_CREATED, {"session": session.model_dump(mode="json")}, session.id
        )
        await self._bus.publish(
            types.SESSION_STATE, {"state": session.state, "error": None}, session.id
        )
        await self._bus.publish_many(chat.history, session.id)
        return session

    async def send(
        self,
        session_id: str,
        text: str,
        attachment_ids: list[str],
        interrupt: bool = False,
        sender: Sender = USER,
    ) -> SendResult:
        """Start a turn, or queue the message while one runs. Without a live run, the agent
        is resumed from its last session. With `interrupt`, a running turn is stopped and
        the message starts as soon as it ends, ahead of the rest of the queue.

        Refused while Claude Code has the chat open elsewhere, since both would write it.
        A pending review of the session's work stays: only a turn that changes the work
        replaces it (B56). While the daemon publishes the work, the message is queued and
        starts once that is done.
        """
        session = await self._store.get(session_id)
        require_open(session)
        engine = self._engines.of(session)
        if session.pixie_id is not None or session.started_by_pixie is not None:
            engine.require("pixies")
        await self._require_ready(engine, session.model)
        if sender.origin is None:
            # What the daemon sends, such as a called pixie's report, may name any pixie.
            await self._refuse_member_calls(session, text)
        await self._require_not_open_elsewhere(session)
        attachments = await self._attachments.for_session(attachment_ids, session_id)
        await require_features(self._local, session.model, attachments)
        answers = sender.origin != RESTART_RESUME.origin
        if session.state is SessionState.WAITING and answers and not self.has_run(session_id):
            # What a restart left waiting is answered by this message instead (B177.1).
            await self._approvals.expire(session_id, BLOCKING, "a message came instead")
        if session.archived_at is not None and sender.from_pixie is None and sender.origin is None:
            # The user writing to an archived chat brings it back to the active list.
            await self._save_changes(session_id, {"archived_at": None})
        live = self._live.setdefault(session_id, LiveSession(session_id))
        await live.settled.wait()
        # Read again: the session may have been closed or deleted while this waited.
        session = await self._store.get(session_id)
        require_open(session)
        # Nothing is awaited from here until the turn starts, so of two messages sent at
        # once the second is queued (D032), and nothing starts on a session that is being
        # closed, archived or deleted, or while the daemon stops (BUG-53).
        if self._stopping or live.stopped:
            msg = f"session {session_id!r} was stopped meanwhile; send the message again"
            raise SessionBusyError(msg)
        if live.busy or live.publishing or self._limits.paused(session_id):
            # Paused at the usage limit, it waits until the limit resets (B78).
            return await self._enqueue(live, session, text, attachments, interrupt, sender)
        if _forked_worktree(session):
            # A forked worktree chat gets its worktree with its first message (B59); a
            # chat whose worktree could not be made has failed instead.
            repo = self._repos.get(session.repo)
            live.start(
                lambda: self._turns.guard(
                    live,
                    self._turns.start_later(live, session, repo, attachments, sender, text),
                )
            )
            return SendResult(**session.model_dump())
        require_cwd(session)
        live.start(
            lambda: self._turns.guard(
                live, self._turns.submit(live, text, attachments, sender=sender)
            )
        )
        return SendResult(**session.model_dump())

    async def _enqueue(
        self,
        live: LiveSession,
        session: Session,
        text: str,
        attachments: list[Attachment],
        interrupt: bool,
        sender: Sender,
    ) -> SendResult:
        if not interrupt:
            steered = await self._turns.steering.send(live, text, attachments, sender)
            if steered is not None:
                return SendResult(**session.model_dump(), queued_message=steered)
        if not live.turn_active:
            live.held = True
        queued = await self._queue.add(session.id, text, attachments, interrupt, sender)
        if interrupt and live.nudgeable:
            await self._nudge(live)
        # What held the session may have ended while the message was stored (BUG-85).
        await self._turns.release_held(live)
        return SendResult(**session.model_dump(), queued_message=queued)

    async def queued(self, session_id: str) -> list[QueuedMessage]:
        await self._store.get(session_id)
        return await self._queue.messages(session_id)

    async def cancel_queued(self, session_id: str, message_id: str) -> None:
        """Remove a queued message; one written into the turn only until the agent reads
        it (409 `message_taken`, B59).
        """
        await self._store.get(session_id)
        await self._turns.steering.remove(self._live.get(session_id), session_id, message_id)

    async def send_now(self, session_id: str, message_id: str) -> None:
        """Send a pending message now, first in line (B160). On an engine that can, the
        agent reads it at once while the turn's tools and subagents go on in the
        background, as with Claude Code's own Send now: nothing is stopped, and the agent
        stops what the message asks it to. Elsewhere a running turn is stopped so it
        starts right after, as a nudge does (D036), but not while subagents or called
        pixies work, which that would stop too: the message goes into the running turn
        instead, read at the agent's next step. On an idle session it starts at once;
        while the work is published or a restore holds the session it waits, first in
        line. One the agent already read stays in its turn (B59).
        """
        session = await self._store.get(session_id)
        require_open(session)
        await self._queue.make_urgent(session_id, message_id)
        # The user's choice to send now ends a usage limit pause (B78).
        await self._limits.clear(session_id, "resumed")
        live = self._live.setdefault(session_id, LiveSession(session_id))
        if live.nudgeable:
            if await self._turns.steering.send_now(live, message_id):
                return
            if await self._subagents_work(session_id):
                await self._turns.steering.flush(live)
                return
            await self._nudge(live, message_id)
        elif not live.busy and not live.publishing and not live.stopped and not self._stopping:
            await self._require_not_open_elsewhere(session)
            require_cwd(session)
            live.start(lambda: self._turns.guard(live, self._turns.deliver_next(live)))

    async def _subagents_work(self, session_id: str) -> bool:
        return self._subagents_working is not None and await self._subagents_working(session_id)

    async def _nudge(self, live: LiveSession, message_id: str | None = None) -> None:
        """Stop the turn so the queue's first message starts right after it. Messages in
        the turn the agent has not read wait in the queue again; when it already read
        `message_id`, the turn goes on (B59).
        """
        async with live.steering:
            taken = await self._turns.steering.retract(live)
            if message_id is not None and message_id in taken:
                return
            live.resume_queue = True
            await self._approvals.expire(live.session_id, BLOCKING, "interrupted by the user")
            await self._turns.stop(live)

    async def files(self, session_id: str, query: str) -> list[str]:
        """Files in the session's working directory matching `query`, for @ mentions."""
        session = await self._store.get(session_id)
        cwd = require_workspace(session)
        if session.pixie_id is not None or not await self._repos.has_git(session.repo):
            return await self._files.search(cwd, query, git=False)
        return await self._files.search(cwd, query)

    async def interrupt(self, session_id: str) -> None:
        """Stop the turn. Messages written into it that the agent has not read are taken
        back first, so they wait for the next turn instead of running after the Stop (B59).
        A chat paused at the usage limit stops going on: the pause ends and its messages
        wait, as after any Stop (B78). A Stop ends Autopilot: someone is watching.
        """
        await self._store.get(session_id)
        await self.autopilot.end(session_id, "stopped")
        await self._approvals.expire(session_id, BLOCKING, "interrupted by the user")
        await self._approvals.expire_run(session_id, "interrupted by the user")
        live = self._live.get(session_id)
        stopped = False
        if live is not None:
            async with live.steering:
                await self._turns.steering.retract(live)
                stopped = await self._turns.stop(live)
        if await self._end_pause(session_id, "stopped", turn_stopped=stopped):
            return
        if not stopped and await self._stop_restored(session_id):
            return
        if not stopped:
            msg = f"session {session_id!r} has no turn in progress"
            raise NoTurnInProgressError(msg)

    async def _stop_restored(self, session_id: str) -> bool:
        """A chat a restart left waiting on the user, with no run, stops waiting (B177.1)."""
        session = await self._store.get(session_id)
        if session.state is not SessionState.WAITING or self.has_run(session_id):
            return False
        await self._states.set(session_id, SessionState.INTERRUPTED)
        return True

    async def stop_task(self, session_id: str, task_id: str) -> None:
        """Stop one running task of the session's agent, a background command or a
        subagent, without stopping the turn; its end arrives as a task event (B59). A
        pixie called with call_pixie stops on every engine, by its call (B112).
        """
        session = await self._store.get(session_id)
        if self._bridge is not None and await self._bridge.stop(session_id, task_id):
            return
        self._engines.of(session).require("stop_task")
        live = self._live.get(session_id)
        run = live.run if live is not None else None
        if run is None:
            msg = f"session {session_id!r} has no agent running"
            raise NoAgentRunError(msg)
        if not await run.stop_task(task_id):
            msg = f"session {session_id!r} has no running task {task_id!r}"
            raise TaskNotFoundError(msg)

    async def close_idle_run(self, session_id: str) -> None:
        """Close the session's agent run now if it is idle, as before the chat continues in
        Claude Code: a later message then resumes the conversation with what was done
        there (PL-15). A turn, background tasks or publishing in progress keep the run.
        """
        live = self._live.get(session_id)
        if live is None:
            return
        # A turn's end is announced in the run's reader, which closing cancels (B99).
        await live.settled.wait()
        if live.busy or live.background_tasks or live.publishing:
            return
        live.cancel_idle_close()
        await live.close_run()

    async def close_idle_runs(self, accounts: Collection[str]) -> None:
        """Close the idle runs opened on any of `accounts`, as idle close does, once the
        user chose another (B98); a busy one waits for its next turn to switch.
        """
        for live in list(self._live.values()):
            if live.run_account in accounts:
                await self.close_idle_run(live.session_id)

    async def update(self, session_id: str, request: UpdateSession) -> Session:
        """Rename, pin or archive; persist new controls and apply them to the live run.

        Archiving closes the agent run but keeps the worktree; the user's next message
        resumes it and unarchives it.
        """
        session = await self._store.get(session_id)
        if session.autopilot is not None and request.permission_mode not in (None, BYPASS):
            msg = "Autopilot keeps the chat in Bypass. Turn it off to change the mode."
            raise InvalidInputError(msg)
        if (request.model, request.permission_mode, request.effort) != (None, None, None):
            require_open(session)
            request = await self._fitting_mode(session, request)
        if request.compact_at is not None:
            require_open(session)
            self._engines.of(session).require("compact_window")
        if request.sandbox is not None:
            require_open(session)
            self._engines.of(session).require("sandbox")
        changes = session_changes(session, request, self._clock.now())
        if not changes:
            return session
        if changes.get("archived_at") is not None:
            await self._release(session_id, "the session was archived")
            await self._moves.drop(session_id)
            # Its records stay: they count as someone else's until it comes back (B177.3.1).
            await self._end_pause(session_id, "archived")
            if self._bridge is not None:
                # The pixies it called stop with it, as subagents end with their run (B112).
                await isolated("the called pixies", session_id, self._bridge.released(session_id))
        session = await self._save_changes(session_id, changes)
        live = self._live.get(session_id)
        if live is not None and {"model", "permission_mode"} & changes.keys():
            # Read back from the store, so of two quick changes the last one wins (D048).
            await self._turns.apply_controls(live)
        return session

    async def set_autopilot(self, session_id: str, request: SetAutopilot) -> Session:
        """Turn Autopilot on, off, or give a run in progress a new budget. Going on, a turn
        in progress is left alone: the chat's next message opens the run Autopilot needs,
        and what already waits for the user is answered at once.
        """
        session = await self._store.get(session_id)
        if not request.on:
            await self.autopilot.end(session_id, "off")
            return await self._store.get(session_id)
        if session.autopilot is not None:
            return await self.autopilot.set_budget(session, request)
        require_open(session)
        if session.archived_at is not None:
            raise InvalidInputError("Unarchive the chat to put it on Autopilot.")
        if self.background_running(session_id):
            # The run they keep has no Autopilot guard, and a new one would stop them
            # (B159 R17).
            raise SessionBusyError(AUTOPILOT_BACKGROUND)
        await self._require_not_open_elsewhere(session)
        mode = session.permission_mode
        await self.update(session_id, UpdateSession(permission_mode=BYPASS))
        started = await self.autopilot.start(session, request, mode)
        await self.autopilot.answer_pending(session_id)
        return started

    # What Autopilot needs (`AutopilotHost`)

    async def resting(self, session_id: str) -> bool:
        live = self._live.get(session_id)
        if self._limits.paused(session_id) or await self._queue.waiting(session_id):
            return False
        if live is None:
            return True
        return not (live.busy or live.publishing or live.stopped or live.background_tasks)

    def worked(self, session_id: str) -> bool:
        live = self._live.get(session_id)
        if live is None:
            return False
        worked, live.worked = live.worked, False
        return worked

    async def continue_chat(self, session_id: str, text: str, interrupt: bool) -> None:
        await self.send(session_id, text, [], interrupt, sender=AUTOPILOT)

    async def stop_turn(self, session_id: str) -> None:
        with suppress(NoTurnInProgressError):
            await self.interrupt(session_id)

    def in_turn(self, session_id: str) -> bool:
        live = self._live.get(session_id)
        return live is not None and live.busy and not live.holding

    async def restore_mode(self, session: Session, run: Autopilot) -> None:
        try:
            await self.update(session.id, UpdateSession(permission_mode=run.mode))
            if run.follows_claude_code_mode:
                await self._save_changes(session.id, {"follows_claude_code_mode": True})
        except NestError as error:
            logger.warning("the mode of session %s stays (%s)", session.id, error)

    async def run_ended(self, session: Session, text: str) -> None:
        await isolated(
            "the end of Autopilot", session.id, self._hooks.autopilot_ended(session, text)
        )

    async def rewind(
        self,
        session_id: str,
        event_id: int,
        dry_run: bool,
        restore: Restore = "code",
        *,
        confirm_shared: bool = False,
    ) -> RewindReply:
        """Rewind the chat to before the user message of event `event_id`, as Claude Code
        does: the files the agent changed since (`code`, IMP-02), the conversation (that
        message and all after it leave the chat; its text comes back for the composer,
        B59), or both; with `dry_run` say what that would do. Only while no turn runs
        (idle, interrupted or failed), in a chat that is not archived, not being published
        and has no background tasks running (BUG-104). A preview never starts Claude Code
        (BUG-94).
        """
        session = await self._store.get(session_id)
        if session.pixie_id is not None:
            # Each pixie run starts fresh, so an earlier run's checkpoints cannot be restored.
            raise PixieChatError(NO_PIXIE_RESTORE)
        self._engines.of(session).require("rewind")
        require_open(session)
        checkpoint = await self._store.checkpoint(session_id, event_id)
        message = await self._rewinds.user_message(session_id, event_id)
        # Files come back from Nest's own snapshot; the conversation needs the engine's id.
        files_only = (
            restore == "code" and await self._store.snapshot(session_id, event_id) is not None
        )
        if message is None or (checkpoint is None and not files_only):
            if dry_run:
                return RewindReply(can_rewind=False, error=NO_CHECKPOINT, restore=restore)
            raise CannotRewindError(NO_CHECKPOINT)
        require_workspace(session)
        await self._require_not_open_elsewhere(session)
        live = self._live.setdefault(session_id, LiveSession(session_id))
        async with live.rewinding:
            problem = self._restore_problem(session, live)
            if problem is not None:
                raise SessionBusyError(problem)
            if dry_run:
                return await self._rewinds.preview(live, session, message, checkpoint, restore)
            await suggestions.withdraw(self._bus, live)
            return await self._rewinds.rewind(
                live, session, message, checkpoint, restore, confirm_shared=confirm_shared
            )

    async def fork(self, session_id: str, event_id: int) -> ForkReply:
        """A new chat whose conversation is this one's up to before the user message of
        event `event_id`, in the same project and work mode; this chat stays as it is
        (B59). Refused while a turn runs, in a pixie's chat, and for a message Nest has no
        checkpoint for.
        """
        source = await self._store.get(session_id)
        if source.pixie_id is not None:
            raise PixieChatError("A pixie's chat cannot be forked.")
        self._engines.of(source).require("fork")
        require_open(source)
        try:
            require_folder(self._repos.get(source.repo))
        except RepoNotFoundError as error:
            raise InvalidInputError(str(error)) from error
        if self.busy(session_id):
            msg = "A chat can be forked only when no turn is running. Wait for it, or stop it."
            raise SessionBusyError(msg)
        checkpoint = await self._store.checkpoint(session_id, event_id)
        message = await self._rewinds.user_message(session_id, event_id)
        if checkpoint is None or message is None:
            raise CannotRewindError(NO_CHECKPOINT)
        return await self._rewinds.fork(source, message, checkpoint)

    def _restore_problem(self, session: Session, live: LiveSession) -> str | None:
        """Why the chat's files cannot be restored now, in words for the user."""
        if session.archived_at is not None:
            return "Files cannot be restored in an archived chat. Unarchive it first."
        if self._stopping or live.stopped:
            return "This chat is being closed or archived, so its files cannot be restored."
        if live.busy:
            return (
                "Files can be restored only when no turn is running. Wait for the turn to "
                "end, or stop it."
            )
        if live.publishing:
            return (
                "Files cannot be restored while Nest commits or pushes this chat's work. "
                "Try again when that is done."
            )
        if live.background_tasks:
            return (
                "Files cannot be restored while the agent's background tasks run. "
                "Wait for them to finish."
            )
        return None

    async def close(self, session_id: str, remove_worktree: bool) -> Session:
        require_open(await self._store.get(session_id))
        async with self._stopped(session_id, "the session was closed") as session:
            await self._limits.clear(session_id, "closed")
            await self._queue.clear(session_id)
            await self._moves.drop(session_id)
            worktree = worktree_of(session)
            if remove_worktree and worktree is not None:
                repo = self._repos.get(session.repo)
                # Its commits are the merged pull request's; files it holds would be lost.
                if not await self._holds_work(repo, worktree, files_only=True):
                    await self._remove_worktree(repo, session, worktree)
            # A closed chat takes no shared file any more (B177.3.1).
            await self._store.leave_shared_files(session_id)
            return await self._states.set(session_id, SessionState.CLOSED)

    async def close_keeping_work(self, session_id: str) -> bool:
        """Close the session; its worktree is removed only when it holds no work (B41), as
        `_remove_worktree` allows. Returns whether its worktree was kept. Checked after the
        agent stopped, so it cannot add work meanwhile.
        """
        session = await self.close(session_id, remove_worktree=False)
        worktree = worktree_of(session)
        if worktree is None:
            return False
        if await self._worktrees.has_work(worktree):
            return True
        return not await self._remove_worktree(self._repos.get(session.repo), session, worktree)

    async def purge(self, session_id: str, along_with: Collection[str] = ()) -> None:
        """Delete the session for good: its run and all it stored. Its branch stays. Its
        worktrees stay too when it is a movable chat: the user decides when a worktree goes
        (B119), and any chat of the project can remove it. Any other chat's worktree goes
        with it unless it holds work (B141); `along_with` are the other sessions deleted in
        the same operation: they do not keep a worktree they share with this one.
        """
        await self._store.get(session_id)
        self._limits.forget(session_id)
        async with self._stopped(session_id, "the session was deleted") as session:
            worktree = None if session.movable else worktree_of(session)
            if worktree is not None:
                # Without the repo's config git cannot clean up; the rest is deleted anyway.
                with suppress(RepoNotFoundError):
                    repo = self._repos.get(session.repo)
                    if not await self._holds_work(repo, worktree):
                        await self._remove_worktree(repo, session, worktree, along_with)
            await self._attachments.delete_files(session_id)
            with suppress(RepoNotFoundError):
                await FileCheckpoints.forget(session_id, self._repos.get(session.repo).path)
            await self._store.delete(session_id)
        await self._hooks.purged(session_id)
        # Not a session event: the session's events are gone with it.
        await self._bus.publish(types.SESSION_DELETED, {"session_id": session_id})

    async def _holds_work(
        self, repo: RepoConfig, worktree: Worktree, *, files_only: bool = False
    ) -> bool:
        """Whether removing the worktree would lose work (B141), and it stays: changes and
        untracked files, and unless `files_only` commits not on the base branch. When git
        cannot tell, it does.
        """
        try:
            risk = await self._worktrees.at_risk(repo, worktree)
        except GitError as error:
            logger.warning("keeping the worktree %s: checking it failed (%s)", worktree.path, error)
            return True
        held = bool(risk.files) if files_only else not risk.empty
        if held:
            logger.info("keeping the worktree %s: it has %s", worktree.path, risk.summary())
        return held

    async def _remove_worktree(
        self,
        repo: RepoConfig,
        session: Session,
        worktree: Worktree,
        along_with: Collection[str] = (),
    ) -> bool:
        """Remove the session's worktree unless another chat that is not closed (and not in
        `along_with`) works in it, or Nest did not make it (B96). Returns whether it was
        removed. Its branch always stays: Nest deletes no branch.
        """
        return await self._remove_unused(repo, worktree, {session.id, *along_with})

    async def remove_unused_worktree(self, repo: RepoConfig, worktree: Worktree) -> bool:
        """Remove a worktree no open chat works in, if Nest made it, such as a merged one
        (B141); its branch stays. Returns whether it was removed.
        """
        return await self._remove_unused(repo, worktree, set())

    async def _remove_unused(
        self, repo: RepoConfig, worktree: Worktree, excluding: Collection[str]
    ) -> bool:
        users = await self._store.worktree_users(excluding)
        if await asyncio.to_thread(among, worktree.path, users):
            return False
        removed = await self._worktrees.remove(repo, worktree)
        if removed:
            await self._moves.worktree_removed(repo.name, worktree.path)
        return removed

    @asynccontextmanager
    async def publishing(self, session_id: str) -> AsyncGenerator[None]:
        """Hold new turns off while the daemon commits, pushes or merges the session's work
        (BUG-14): a message sent meanwhile is queued and starts afterwards, and a turn the
        agent starts on its own waits. A queue held by a Stop keeps waiting (BUG-61).
        """
        await self._store.get(session_id)
        live = self._live.setdefault(session_id, LiveSession(session_id))
        live.published.clear()
        try:
            yield
        finally:
            live.published.set()
            if self._live.get(session_id) is live:
                await self._turns.release_held(live)

    def background_running(self, session_id: str) -> bool:
        """Whether the agent reports background tasks running in this process (BUG-57)."""
        live = self._live.get(session_id)
        return live is not None and live.background_tasks > 0

    async def recover(self) -> None:
        """On startup, turns cut off by the previous process are marked, for `carry_on` to
        resume (B177.1), and messages written into them wait for a turn again (B59).
        Worktree changes they recorded are applied now, before any message can start
        (B119), and the files they changed are recorded for their checkpoints (B159 R10).
        Agents a killed daemon left running are ended, as they hold their chats.
        """
        await self._queue.unsend_all()
        await self._store.end_all_naming()
        await FileCheckpoints(self._store).turns_cut_off()
        cut_off_ids = await self._store.interrupt_in_flight()
        for session_id in cut_off_ids:
            # A hard kill cut it off at its last event (B177.1).
            cut_off = await self._store.last_event_at(session_id) or self._clock.now()
            await self._bus.publish(
                types.SESSION_STATE,
                {"state": SessionState.INTERRUPTED, "error": None, CUT_OFF_AT: cut_off.isoformat()},
                session_id,
            )
        await self._end_leftovers(cut_off_ids)
        await self._limits.load()
        await self.autopilot.load()
        for session_id in await self._store.pending_worktree_changes():
            self._finish_moves(session_id)

    async def _end_leftovers(self, session_ids: Sequence[str]) -> None:
        try:
            sessions = [await self._store.get(session_id) for session_id in session_ids]
            claude_ids = {s.provider_session_id for s in sessions if s.provider_session_id}
            await end_leftovers(self._live_chats, claude_ids)
        except Exception:
            # It must never keep the daemon from starting.
            logger.exception("agents left running by the last daemon were not ended")

    def _finish_moves(self, session_id: str) -> None:
        live = self._live.setdefault(session_id, LiveSession(session_id))
        live.start(lambda: self._turns.guard(live, self._turns.finish_moves(live)))

    async def start(self, tick: timedelta = LIMIT_TICK) -> None:
        """Go on with the chats paused at the usage limit when their time comes; those
        whose time passed while the daemon was down go on at once (B78).
        """
        self._limit_task = asyncio.create_task(self._limit_loop(tick))

    async def _limit_loop(self, tick: timedelta) -> None:
        while True:
            await self.tick_limits()
            await self.autopilot.tick()
            await asyncio.sleep(tick.total_seconds())

    async def tick_limits(self) -> None:
        """Go on with every paused chat whose time has come (B78). One that Claude Code has
        open elsewhere is left to it: its pause ends, and its messages wait.
        """
        for session_id in self._limits.take_due(self._clock.now()):
            try:
                await self._limits.cleared(session_id, "reset")
                await self._require_not_open_elsewhere(await self._store.get(session_id))
                await self._go_on(session_id)
            except Exception as error:
                logger.warning(
                    "going on with session %s after the usage limit failed (%s)", session_id, error
                )

    async def resume_limit(self, session_id: str) -> Session:
        """Resume now: end the chat's usage limit pause and go on at once (B78). A limit
        that still holds pauses it again. 409 when it is not paused.
        """
        session = await self._store.get(session_id)
        require_open(session)
        await self._require_not_open_elsewhere(session)
        require_cwd(session)
        if not await self._limits.clear(session_id, "resumed"):
            msg = f"session {session_id!r} is not paused at the usage limit"
            raise NotPausedError(msg)
        await self._go_on(session_id)
        return await self._store.get(session_id)

    async def _go_on(self, session_id: str) -> None:
        """After a usage limit pause: the queued messages in their order, else the message
        that lets Claude continue, shown as Nest's (B78). A turn in progress starts the
        queue at its end; one held by publishing, once that is done.
        """
        live = self._live.setdefault(session_id, LiveSession(session_id))
        if self._stopping or live.stopped or live.busy:
            return
        if not await self._queue.waiting(session_id):
            await self._queue.add(session_id, CONTINUE_TEXT, [], sender=LIMIT_RESUME)
        live.held = True
        await self._turns.release_held(live)

    async def _end_pause(
        self, session_id: str, reason: ClearReason, turn_stopped: bool = False
    ) -> bool:
        """End the chat's usage limit pause without going on: its messages wait, as after
        a Stop, and the chat shows interrupted unless a turn it stopped ends so (B78).
        False when it was not paused.
        """
        if not await self._limits.clear(session_id, reason):
            return False
        live = self._live.get(session_id)
        if live is not None:
            live.held = False
        if not turn_stopped:
            await self._states.set(session_id, SessionState.INTERRUPTED)
        return True

    async def shutdown(self) -> None:
        """Stop every agent. A turn cut off here is interrupted, as after a hard kill. Usage
        limit pauses stay for the next start (B78).
        """
        self._stopping = True
        task, self._limit_task = self._limit_task, None
        if task is not None:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        lives = list(self._live.values())
        self._live.clear()
        # What the runs wait on is shown again at the next start (B177.1).
        self._approvals.keep_for_restart()
        # One session's failure must not leave the others running or skip the rest of
        # the daemon's shutdown.
        results = await asyncio.gather(
            *(self._shut_down(live, "the daemon stopped", restart=True) for live in lives),
            return_exceptions=True,
        )
        for live, result in zip(lives, results, strict=True):
            if isinstance(result, Exception):
                logger.error("stopping session %s failed", live.session_id, exc_info=result)
        await self.autopilot.shutdown()
        await self.namer.shutdown()
        await self.guesser.shutdown()

    async def _refuse_member_calls(self, session: NewSession, text: str) -> None:
        """422 for a message that calls a pixie of a team on its own: a team's pixies are
        called only with their team (B46). A pixie's chat offers no teams.
        """
        problem = (await self._turns.chat_agents(session)).member_call(text)
        if problem is not None:
            raise PixieInTeamError(problem)

    async def _require_not_open_elsewhere(self, session: Session) -> None:
        if session.provider_session_id is None:
            return
        elsewhere = await asyncio.to_thread(
            self._live_chats.open_elsewhere,
            session.provider_session_id,
            self.has_run(session.id),
        )
        if elsewhere:
            raise ChatOpenElsewhereError

    @asynccontextmanager
    async def _stopped(self, session_id: str, reason: str) -> AsyncGenerator[Session]:
        """Expire everything pending and stop the agent, then yield the session as it is
        now. Until the block ends (the session is closed or deleted), its live state stays,
        marked stopped, so a message sent meanwhile is refused instead of starting a new
        run (BUG-53).
        """
        live = self._live.setdefault(session_id, LiveSession(session_id))
        live.stopped = True
        try:
            await self._approvals.expire(session_id, tuple(ApprovalKind), reason)
            await self._approvals.expire_run(session_id, reason)
            await live.stop()
            # Read again: setup may have created the worktree while the session was starting.
            yield await self._store.get(session_id)
        finally:
            self._forget(live)

    async def _release(self, session_id: str, reason: str) -> None:
        """Stop the agent of a session that stays open; the next message starts a new run."""
        live = self._live.get(session_id)
        if live is None:
            return
        live.stopped = True
        try:
            await self._shut_down(live, reason)
        finally:
            self._forget(live)

    def _forget(self, live: LiveSession) -> None:
        if self._live.get(live.session_id) is live:
            del self._live[live.session_id]

    async def _shut_down(self, live: LiveSession, reason: str, *, restart: bool = False) -> None:
        """With `restart` the daemon stops: what the run waits on stays for the next start,
        and a turn cut off is marked for it to carry on (B177.1), unless the user had
        stopped it already.
        """
        stopped_by_user = live.interrupted and not live.resume_queue
        if not restart:
            await self._approvals.expire(live.session_id, BLOCKING, reason)
            await self._approvals.expire_run(live.session_id, reason)
        await live.stop()
        # The agent is gone; what was written into its turn waits for a turn again (B59).
        await self._queue.unsend_all(live.session_id)
        if live.turn_active:
            live.turn_active = False
            duration = live.turn_ms(self._clock.now())
            now = self._clock.now().isoformat()
            await self._states.set(
                live.session_id,
                SessionState.INTERRUPTED,
                turn={"duration_ms": duration},
                details={CUT_OFF_AT: now} if restart and not stopped_by_user else None,
            )

    async def _save_changes(self, session_id: str, changes: dict[str, object]) -> Session:
        return await save_changes(self._store, self._bus, session_id, changes)

    async def _effort(
        self, engine: Engine, model: str | None, chosen: Effort | None, default: Effort | None
    ) -> Effort | None:
        """The chosen effort, refused (422) when the model does not take it; the default
        effort only when the model takes it; else Medium or the closest level the model
        takes (B94). Unchecked while the model list is unknown.
        """
        option = await engine.find(model)
        if option is None:
            return chosen or default
        if chosen is not None:
            problem = effort_problem(option, chosen)
            if problem is not None:
                raise InvalidInputError(problem)
            return chosen
        if default is not None and effort_problem(option, default) is None:
            return default
        return closest_effort(option.effort_levels)

    async def _require_ready(self, engine: Engine, model: str | None) -> None:
        """409 when the chat cannot run now: its engine is not signed in (Codex), or its
        local model's server does not answer (B106), which needs no sign in.
        """
        if is_local(model):
            await self._require_local().require_running(model)
        else:
            await engine.require_ready()

    def _require_local(self) -> LocalSource:
        return require(self._local)

    def _defaults_engine(self, defaults: AgentDefaults) -> Engine:
        """The agent defaults' engine; the default one when they name none (B94)."""
        if defaults.provider is None:
            return self._engines.default
        return self._engines.by_name(defaults.provider)

    async def _fitting_mode(self, session: Session, request: UpdateSession) -> UpdateSession:
        """`request`, refused (422) when its model and mode do not fit (`fitting_mode`)."""
        mode = await self.fitting_mode(
            request.model or session.model,
            request.permission_mode,
            session.permission_mode,
            model_changed=request.model is not None,
            engine=self._engines.of(session),
        )
        return request.model_copy(update={"permission_mode": mode})

    async def fitting_mode(
        self,
        model: str | None,
        chosen: PermissionMode | None,
        current: PermissionMode,
        *,
        model_changed: bool,
        engine: Engine | None = None,
    ) -> PermissionMode | None:
        """The mode to save as a chat's or pixie's model and mode change: `chosen`,
        refused (422) when `model` does not run in it. With none chosen, one in Auto moved
        to a model without it asks again (`default`) instead (BUG-86); otherwise None,
        which keeps the mode it has. `engine` is the chat's, None the default one.
        """
        engine = engine or self._engines.default
        if (
            model_changed
            and chosen is None
            and current == AUTO
            and await self._mode_problem(engine, model, AUTO)
        ):
            return DEFAULT_MODE
        await self._require_mode(engine, model, chosen)
        return chosen

    async def _require_mode(
        self, engine: Engine, model: str | None, mode: PermissionMode | None
    ) -> None:
        """422 when the engine's list knows the model and it does not run in `mode`."""
        problem = await self._mode_problem(engine, model, mode)
        if problem is not None:
            raise InvalidInputError(problem)

    async def _mode_problem(
        self, engine: Engine, model: str | None, mode: PermissionMode | None
    ) -> str | None:
        """Why `model` does not run in `mode`; None when it does or the list is unknown."""
        option = await engine.find(model)
        return None if option is None else mode_problem(option, mode)

    async def _confirm_removal(
        self, run_session_id: str, payload: dict[str, JsonValue], notice: str
    ) -> bool:
        """The user's own yes to removing a worktree with work, asked for the run of
        `run_session_id` as its permission prompts are (B141).
        """
        return await self.choose(run_session_id, payload, notice) != "deny"

    async def choose(
        self, run_session_id: str, payload: dict[str, JsonValue], notice: str
    ) -> Choice:
        """The user's own answer on a card for the run of `run_session_id`, which no rule,
        mode, Autopilot or pixie answers, such as letting a chat use an app (B150).
        """

        async def keep_mode(_session_id: str, _mode: PermissionMode) -> None:
            return None

        prompts = SessionPrompts(
            run_session_id, self._approvals, self._store, self._on_waiting, keep_mode, self._calls
        )
        return await prompts.choose({**payload, USER_ONLY: True}, notice)

    def _handler_for(self, live: LiveSession) -> ApprovalHandler:
        async def on_mode(_session_id: str, mode: PermissionMode) -> None:
            await self._engine_mode(live, mode)

        return SessionPrompts(
            live.session_id,
            self._approvals,
            self._store,
            self._on_waiting,
            on_mode,
            calls=self._calls,
            autopilot=self.autopilot,
        )

    async def _engine_mode(self, live: LiveSession, mode: PermissionMode) -> None:
        """The agent's engine reported its mode: the one Claude Code's own settings chose,
        an approved plan's, or a switch it made. The run has it now, and the session
        records and announces it. The mode the run already has is Nest's own change
        echoed back: a newer choice saved meanwhile stays (BUG-62).
        """
        if mode == live.run_mode:
            return
        live.run_mode = mode
        if mode == BYPASS:
            # Opened in bypass by Claude Code's own setting: it may switch back live (D046).
            live.run_bypass = True
        session = await self._store.get(live.session_id)
        changes: dict[str, object] = {}
        if session.permission_mode != mode:
            changes["permission_mode"] = mode
        if session.follows_claude_code_mode:
            changes["follows_claude_code_mode"] = False
        if changes:
            await self._save_changes(live.session_id, changes)

    async def _on_waiting(self, session_id: str, waiting: bool) -> None:
        live = self._live.get(session_id)
        if live is None or live.stopped:
            return  # closing or shutting down; that sets the final state
        async with live.prompts:
            current = (await self._store.get(session_id)).state
            target = SessionState.WAITING if waiting else SessionState.RUNNING
            if current in (SessionState.RUNNING, SessionState.WAITING) and current is not target:
                await self._states.set(session_id, target)


async def _no_usage(_session: Session) -> float | None:
    return None


def _autopilot_mode(request: CreateSession) -> SessionMode | None:
    """A chat that starts on Autopilot works in a worktree unless told otherwise."""
    return "worktree" if request.autopilot is not None and request.autopilot.on else None


def _forked_worktree(session: Session) -> bool:
    """An idle worktree chat without its worktree yet: a fork (B59)."""
    return (
        session.mode == "worktree"
        and session.worktree_path is None
        and session.state is SessionState.IDLE
    )


def _repo_mode(repo: RepoConfig) -> SessionMode | None:
    """The repo's own choice, when its config sets `[worktree] default`."""
    if repo.worktree.default is None:
        return None
    return "worktree" if repo.worktree.default else "in_place"


def _compact_at(engine: Engine, size: int | None) -> int | None:
    """The size a new chat on `engine` compacts at: none on an engine without the setting,
    which compacts its own way (B146).
    """
    return size if engine.supports("compact_window") else None


def pixie_sandbox(engine: Engine, switch: bool | None, setting: SandboxDefault) -> bool:
    """Whether a pixie's chats run in `engine`'s sandbox: its own switch, else the setting,
    for which a pixie always works alone (B177.2).
    """
    return _sandbox(engine, switch, setting, alone=True)


def _sandbox(engine: Engine, chosen: bool | None, setting: SandboxDefault, *, alone: bool) -> bool:
    """Whether a new chat runs in its engine's own sandbox (B177.2): as chosen, else as
    the setting says for a chat working alone or not; never on an engine without one.
    """
    if not engine.supports("sandbox"):
        return False
    if chosen is not None:
        return chosen
    return setting == "every" or (setting == "alone" and alone)


async def _claude_small() -> str:
    """Claude's cheapest model, for small calls of Nest's own such as drafting a pixie."""
    return CLAUDE_SMALL_MODEL
