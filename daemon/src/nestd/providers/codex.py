"""Codex provider on `codex app-server` (B91, D113).

Each run is one app-server process with one thread: started, or resumed by the thread id
Nest keeps as the session's provider session id. Each user message is a turn
(`turn/start`) with the run's current model, thinking level and permissions, so a changed
model or mode applies from the next turn. A message written into a running turn goes in
with `turn/steer`.

What Codex cannot do is reported unsupported (`CODEX_UNSUPPORTED`), so clients hide it:
slash commands and taking back a steered message. A rewound or forked conversation is
Codex's own `thread/fork` through the turn before the message (B145); files come back from
Nest's git snapshots, as on every engine. Stage 2 serves a run's Nest tools (a
pixie's memory, habits and Nest actions, artifacts, calling pixies) to Codex as a local MCP
server (`codex_tools`) that the thread's `config` names, so pixies run on Codex and Codex
chats call pixies. The thread's developer instructions name those tools, so the model finds
them among the user's own.

B112 uses Codex's own mechanisms where Claude's have an equivalent: the pixies on Codex a
run calls are Codex's own subagents (agent roles of the thread, `codex_roles`, followed as
Claude's subagents, `codex_agents`), Codex asks its questions with `request_user_input`
(the experimental API, `codex_questions`), its plan is the run's task list, and a pixie's
skill list switches the other skills off for its thread (`skills.config`).
"""

import asyncio
import logging
import os
import re
from collections.abc import Mapping
from dataclasses import replace
from pathlib import Path

from pydantic import JsonValue

from nestd.config.models import PermissionMode
from nestd.errors import ConflictError
from nestd.local.run import codex_config
from nestd.providers.base import (
    AgentTool,
    ApprovalHandler,
    ContextUsage,
    ForkPoint,
    McpServer,
    PlanRequest,
    ProviderEventSink,
    ProviderFeature,
    ResultInfo,
    RewindResult,
    SessionSpec,
    UserInput,
    with_files,
)
from nestd.providers.claude_tools import NEST_SERVER, TOOL_SERVER
from nestd.providers.codex_agents import CodexAgents, Subthread
from nestd.providers.codex_approvals import CodexApprovals, RunPermissions
from nestd.providers.codex_engine import DEFAULT_MODEL, NOT_SIGNED_IN, initialize, read_login
from nestd.providers.codex_events import STEERED, CodexStream
from nestd.providers.codex_items import items, obj, text
from nestd.providers.codex_modes import CodexPermissions, codex_permissions
from nestd.providers.codex_process import (
    CodexBinary,
    TransportFactory,
    app_server_launch,
    bundled_binary,
    spawn,
)
from nestd.providers.codex_roles import CodexRoles, read_only, skill_overrides
from nestd.providers.codex_rpc import CodexRpc, JsonObject
from nestd.providers.codex_tools import ToolHost
from nestd.providers.push_block import PushBlock, helpers, push_block, subagent_hook_args
from nestd.providers.shell_env import ShellEnvSource, no_shell_env

logger = logging.getLogger(__name__)

# A review guide needs a run with every tool off, which Codex has no setting for (B149).
# A side chat needs a run that reads only its folders, but Codex runs the commands it knows
# to be read-only unasked, anywhere on disk (B177.8.5).
CODEX_UNSUPPORTED: frozenset[ProviderFeature] = frozenset(
    {"slash_commands", "withdraw", "review_guide", "side_chat"}
)
# Codex's own words when its plan is approved (B145).
IMPLEMENT_PLAN = "Implement the plan."
NO_REWIND = (
    "Codex keeps no file checkpoints of its own, and Nest keeps them only in folders with git."
)
# Codex's approval mode that asks before each call of an MCP tool.
ASK = "prompt"
# What Codex accepts as an MCP server's name; a tool name is kept to the same, so a dotted
# config key cannot be broken by one.
_CONFIG_NAME = re.compile(r"[A-Za-z0-9_-]+")
_CONNECTOR_STATUSES = {
    "connected": "connected",
    "starting": "pending",
    "notStarted": "pending",
    "authenticationRequired": "needs-auth",
    "failed": "failed",
    "cancelled": "failed",
    "disabled": "disabled",
}
# Codex offers its question tool outside its own plan mode only with this feature (B112),
# still under development in 0.163, so its warning about that is kept out.
QUESTIONS_CONFIG: JsonObject = {
    "features.default_mode_request_user_input": True,
    "suppress_unstable_features_warning": True,
}
AGENTS_HINT = (
    "Pixies are agent roles here: @<slug> in a message calls the pixie <slug>. Spawn it with"
    " spawn_agent, `agent_type` set to its slug, give it the request and wait for its"
    " result. Pixie roles: {roles}."
)


class CodexNotSignedInError(ConflictError):
    """Codex has no login, so it cannot run turns (B91)."""

    code = "codex_not_signed_in"

    def __init__(self) -> None:
        super().__init__(NOT_SIGNED_IN)

    def payload(self) -> dict[str, JsonValue]:
        return {"detail": str(self), "code": self.code}


class CodexRun:
    steers = True
    sends_now = False
    # Only Codex's terminal app names threads; `app-server` leaves them unnamed (0.163).
    names_chats = False
    placeholder_title = False

    def __init__(
        self,
        spec: SessionSpec,
        sink: ProviderEventSink,
        tools: ToolHost | None = None,
        handler: ApprovalHandler | None = None,
    ) -> None:
        """`tools` serves the run's Nest tools while it is open; closing the run stops them,
        and removes the files of the pixies it calls natively (`attach`). `handler` takes
        the plans Codex proposes in its plan mode (B145).
        """
        self._spec = spec
        self._sink = sink
        self._model = spec.model if spec.local is None else spec.local.model
        self._mode: PermissionMode | None = spec.permission_mode
        self.stream = CodexStream(sink, CodexAgents(sink, spec.call_rules))
        self.stream.role_models = {
            slug: agent.model for slug, agent in spec.subagents.items() if agent.model
        }
        self._rpc: CodexRpc | None = None
        self._tools = tools
        self._roles: CodexRoles | None = None
        self._handler = handler
        # The thread's model as Codex opened it, for its plan mode's settings.
        self.thread_model = ""
        # The last turn was sent in Codex's plan mode, so the next one says it leaves it.
        self._planned = False
        # Plan reviews and suggestion requests under way; closing the run cancels them.
        self._pending: set[asyncio.Task[None]] = set()
        if handler is not None:
            self.stream.on_plan = self._on_plan
        if spec.suggest_replies:
            self.stream.on_turn_done = self._predict

    def attach(self, rpc: CodexRpc, thread_id: str, roles: CodexRoles | None = None) -> None:
        self._rpc = rpc
        self.stream.thread_id = thread_id
        self._roles = roles

    def permissions(self, thread_id: str = "") -> RunPermissions:
        """The run's permissions, or a subagent thread's: each pixie on the way from the
        run's agent works in its own mode, the nearest one's
        access holds, and one the call guard refused is allowed nothing.
        """
        spec = self._spec
        run = RunPermissions(
            self._mode,
            spec.guard_git,
            spec.write_root,
            _nest_servers(spec),
            worktrees=spec.guard_worktrees,
        )
        agents = self.stream.agents
        chain: list[Subthread] = []
        thread = agents.thread(thread_id)
        while thread is not None and len(chain) < 64:
            chain.append(thread)
            thread = agents.thread(thread.parent)
        mode, limited = self._mode, False
        for thread in reversed(chain):
            if thread.refused is not None:
                return replace(run, refused=True)
            subagent = spec.subagents.get(thread.role or "")
            if subagent is not None:
                mode = subagent.permission_mode
                limited = read_only(subagent)
        if not chain:
            return run
        # The chat may push when asked, its subagents only if the user lets them (B127).
        guarded = spec.guard_git or spec.guard_subagents
        return replace(run, mode=mode, read_only=limited, guarded=guarded)

    async def closed(self, reason: str) -> None:
        """Codex ended on its own, and with it the run's tools; while the run opens,
        opening fails instead.
        """
        if self._rpc is not None:
            await self._release()
            await self._sink.stopped(reason)

    @property
    def rpc(self) -> CodexRpc:
        assert self._rpc is not None  # noqa: S101 (attached once the thread is open)
        return self._rpc

    @property
    def thread_id(self) -> str:
        assert self.stream.thread_id is not None  # noqa: S101 (set with the connection)
        return self.stream.thread_id

    async def engine_title(self, session_id: str) -> str | None:
        return None

    async def send(self, user_input: UserInput) -> None:
        spec = self._spec
        permissions = _permissions(spec, self._mode)
        # A run with a write root writes only there; its other folders are only read.
        writable = () if spec.write_root is not None else spec.extra_dirs
        params: JsonObject = {
            "threadId": self.thread_id,
            "input": _input(user_input),
            "approvalPolicy": permissions.approval_policy,
            "approvalsReviewer": permissions.reviewer,
            "sandboxPolicy": permissions.sandbox_policy(writable),
        }
        if self._model and self._model != DEFAULT_MODEL:
            params["model"] = self._model
        if self._spec.effort is not None:
            params["effort"] = self._spec.effort
        collaboration = self._collaboration_mode()
        if collaboration is not None:
            params["collaborationMode"] = collaboration
        self.stream.model = self._chosen_model() or None
        response = await self.rpc.request("turn/start", params)
        turn_id = text(obj(response.get("turn")).get("id"))
        # The answer may come after `turn/started`, which already set it.
        if turn_id and self.stream.turn_id is None:
            self.stream.turn_id = turn_id

    def _chosen_model(self) -> str:
        """The model the next turn runs on; "" when the thread's own is unknown."""
        return self._model if self._model and self._model != DEFAULT_MODEL else self.thread_model

    def _collaboration_mode(self) -> JsonObject | None:
        """Codex's own plan mode in Nest's Plan mode (B145), whose proposed plan the user
        reviews; the turn after it says Codex leaves it. None otherwise, or when the
        thread's model is unknown, which the mode needs.
        """
        planning = self._mode == "plan"
        if not planning and not self._planned:
            return None
        model = self._chosen_model()
        if not model:
            return None
        self._planned = planning
        settings: JsonObject = {"model": model, "developer_instructions": None}
        if self._spec.effort is not None:
            settings["reasoning_effort"] = self._spec.effort
        return {"mode": "plan" if planning else "default", "settings": settings}

    async def _on_plan(self, plan: str, info: ResultInfo) -> bool:
        """Codex's own "Implement this plan?" as Nest's plan review, while the turn waits;
        the reader goes on meanwhile.
        """
        task = asyncio.create_task(self._review(plan, info))
        self._pending.add(task)
        task.add_done_callback(self._pending.discard)
        return True

    def _predict(self, turn_id: str) -> None:
        """Asks for the user's likely next message, while the reader goes on (B179)."""
        task = asyncio.create_task(self._request_prediction(turn_id))
        self._pending.add(task)
        task.add_done_callback(self._pending.discard)

    async def _request_prediction(self, turn_id: str) -> None:
        """The request is experimental: a Codex without it, or one that fails, leaves the
        chat without a suggestion and says nothing.
        """
        params: JsonObject = {"threadId": self.thread_id, "sourceTurnId": turn_id}
        try:
            await self.rpc.request("thread/prediction/request", params)
        except Exception as error:
            logger.debug("Codex made no suggestion (%s)", error)

    async def _review(self, plan: str, info: ResultInfo) -> None:
        """Approved, the turn goes on in the chosen mode with Codex's own "Implement the
        plan."; Keep planning with words goes on planning with them; else the turn ends.
        """
        assert self._handler is not None  # noqa: S101 (set whenever plans are reviewed)
        try:
            decision = await self._handler.review_plan(PlanRequest(plan))
            if decision.approved:
                await self.set_permission_mode(decision.mode or "default")
                await self._sink.permission_mode(self._mode or "default")
                await self.send(UserInput(IMPLEMENT_PLAN))
                return
            if decision.message:
                await self.send(UserInput(decision.message))
                return
        except Exception:
            logger.exception("Codex's plan could not be reviewed")
        await self.stream.end_turn(info)

    async def steer(self, user_input: UserInput, message_id: str, *, now: bool = False) -> None:
        """Codex reads the message at its next step, `now` or not; a turn goes on while it
        has unread input, so only a Stop loses it. Its echo carries `message_id` (B59).
        """
        turn_id = self.stream.turn_id
        if turn_id is None:
            msg = "no turn is running to write the message into"
            raise RuntimeError(msg)
        self.stream.steered.add(message_id)
        try:
            await self.rpc.request(
                "turn/steer",
                {
                    "threadId": self.thread_id,
                    "expectedTurnId": turn_id,
                    "input": _input(user_input),
                    "clientUserMessageId": message_id,
                },
            )
        except BaseException:
            self.stream.steered.discard(message_id)
            raise

    async def withdraw(self, message_id: str) -> bool:
        """Codex cannot take a message back while its turn runs; once the turn is over it
        no longer has one it did not read, which then waits in Nest's queue again.
        """
        return self.stream.turn_id is None or message_id not in self.stream.steered

    async def interrupt(self) -> None:
        """Stops the run's own turn; its subagents go on, as Claude's background ones do."""
        turn_id = self.stream.turn_id
        if turn_id is not None:
            await self.rpc.request(
                "turn/interrupt", {"threadId": self.thread_id, "turnId": turn_id}
            )

    async def set_model(self, model: str | None) -> None:
        self._model = model

    async def set_permission_mode(self, mode: PermissionMode) -> None:
        self._mode = mode
        if self._roles is not None:
            # The pixies it calls from now on work in the lower of their mode and this one.
            self._roles.write(mode)

    async def connector_statuses(self) -> list[McpServer]:
        page = await self.rpc.request(
            "mcpServerStatus/list", {"threadId": self.thread_id, "detail": "toolsAndAuthOnly"}
        )
        servers: list[McpServer] = []
        for entry in items(page.get("data")):
            server = obj(entry)
            name = text(server.get("name"))
            if name:
                status = _CONNECTOR_STATUSES.get(text(server.get("runtimeStatus")), "pending")
                servers.append(McpServer(name, status, text(server.get("toolsError")) or None))
        return servers

    async def context_usage(self) -> ContextUsage | None:
        return self.stream.context_usage()

    async def rewind_files(self, checkpoint_id: str, dry_run: bool) -> RewindResult:
        return RewindResult(can_rewind=False, error=NO_REWIND)

    async def stop_task(self, task_id: str) -> bool:
        """Stops one of Codex's subagents (its thread's turn), by its task or call id."""
        return await self.stream.agents.stop(task_id)

    async def close(self) -> None:
        try:
            await self.rpc.close()
        finally:
            await self._release()

    async def _release(self) -> None:
        for pending in self._pending:
            pending.cancel()
        await self.stream.agents.close()
        if self._tools is not None:
            await self._tools.close()
        if self._roles is not None:
            self._roles.close()


class CodexProvider:
    name = "codex"
    unsupported = CODEX_UNSUPPORTED

    def __init__(
        self,
        codex_home: Path | None = None,
        transport: TransportFactory = spawn,
        shell_env: ShellEnvSource = no_shell_env,
        binary: CodexBinary | None = None,
        base_env: Mapping[str, str] | None = None,
    ) -> None:
        """`codex_home` is Codex's home (None: Codex's default, `~/.codex`); `base_env` the
        environment runs start from (None: the daemon's).
        """
        self._codex_home = codex_home
        self._transport = transport
        self._shell_env = shell_env
        self._binary = binary
        self._base_env = base_env

    async def open(
        self, spec: SessionSpec, handler: ApprovalHandler, sink: ProviderEventSink
    ) -> CodexRun:
        servers = {name: tools for name, tools in _served(spec).items() if tools}
        tools = await ToolHost.start(servers) if servers else None
        try:
            run = CodexRun(spec, sink, tools, handler)
            approvals = CodexApprovals(
                handler,
                run.permissions,
                run.stream.file_changes.get,
                run.stream.mcp_call,
                subthread=lambda thread_id: run.stream.agents.thread(thread_id) is not None,
            )
            extra_env = {
                **spec.env,
                **(tools.env() if tools is not None else {}),
                # The account's profile folder (B98) wins over the first account's home.
                **(spec.account.env if spec.account is not None else {}),
            }
            launch = app_server_launch(
                self._binary or bundled_binary(),
                {
                    **(os.environ if self._base_env is None else self._base_env),
                    **await self._shell_env(),
                },
                self._codex_home,
                extra_env,
                spec.cwd,
            )
            block_env = await _push_block_env(spec, launch.env.get("PATH"))
            launch = replace(
                launch,
                args=(*launch.args, *await _subagent_hook(spec)),
                env={**launch.env, **block_env},
            )
            transport = await self._transport(launch)
        except BaseException:
            if tools is not None:
                await tools.close()
            raise
        rpc = CodexRpc(transport, run.stream.handle, approvals.handle, run.closed)
        run.stream.agents.connect(rpc.request, run.stream.handle)
        roles: CodexRoles | None = None
        try:
            await initialize(rpc, experimental=True)
            # A local model's own provider needs no login (B106).
            if spec.local is None and not (await read_login(rpc)).signed_in:
                raise CodexNotSignedInError
            config = _thread_config(spec, block_env) | QUESTIONS_CONFIG
            if spec.local is not None:
                config |= codex_config(spec.local)
            if tools is not None:
                config |= tools.config()
            if spec.nest_decides:
                config |= await _ask_before_mcp_tools(rpc, spec)
            skills = await _folder_skills(rpc, spec)
            if spec.skills:
                config["skills.config"] = skill_overrides(spec.skills, skills)
            if spec.subagents:
                own = {} if tools is None or not spec.tools else _own_server(tools)
                roles = CodexRoles(
                    spec.subagents,
                    spec.nest_decides,
                    spec.write_root,
                    skills,
                    own,
                    guard_pixies=spec.guard_subagents or spec.nest_decides,
                    sandboxed=_sandboxed(spec),
                )
                config |= roles.config(spec.permission_mode)
            thread_id, last_turn, model = await self._open_thread(rpc, spec, config)
        except BaseException:
            await rpc.close()
            await run.stream.agents.close()
            if tools is not None:
                await tools.close()
            if roles is not None:
                roles.close()
            raise
        run.attach(rpc, thread_id, roles)
        run.stream.last_turn = last_turn
        run.thread_model = model
        await sink.provider_session_id(thread_id)
        return run

    async def fork_point(self, cwd: Path, session_id: str, message_id: str) -> ForkPoint | None:
        """A message's checkpoint is the turn before its own, which the cut keeps the thread
        through ("" keeps nothing); one read inside a turn has none (B145).
        """
        if message_id.startswith(STEERED):
            return None
        return ForkPoint(message_id or None)

    async def _open_thread(
        self, rpc: CodexRpc, spec: SessionSpec, config: JsonObject
    ) -> tuple[str, str, str]:
        """The thread's id, its last turn's ("" when it has none) and its model."""
        permissions = _permissions(spec, spec.permission_mode)
        params: JsonObject = {
            "cwd": str(spec.cwd),
            "approvalPolicy": permissions.approval_policy,
            "approvalsReviewer": permissions.reviewer,
            "sandbox": permissions.sandbox,
            "config": config,
        }
        model = spec.model if spec.local is None else spec.local.model
        if model and model != DEFAULT_MODEL:
            params["model"] = model
        instructions = "\n\n".join(
            part
            for part in (spec.system_prompt_append, _tools_hint(spec), _agents_hint(spec))
            if part
        )
        if instructions:
            params["developerInstructions"] = instructions
        if not spec.keep_history:
            params["ephemeral"] = True
        if spec.resume_id is not None and spec.resume_at is not None:
            # A rewound or forked conversation: a new thread through the kept turn (B145).
            fork = {"threadId": spec.resume_id, "lastTurnId": spec.resume_at, **params}
            response = await rpc.request("thread/fork", fork)
        elif spec.resume_id is not None:
            response = await rpc.request("thread/resume", {"threadId": spec.resume_id, **params})
        else:
            response = await rpc.request("thread/start", params)
        thread = obj(response.get("thread"))
        thread_id = text(thread.get("id"))
        if not thread_id:
            msg = "Codex opened no thread"
            raise RuntimeError(msg)
        turns = items(thread.get("turns"))
        last_turn = text(obj(turns[-1]).get("id")) if turns else ""
        return thread_id, last_turn, text(response.get("model"))


def _permissions(spec: SessionSpec, mode: PermissionMode | None) -> CodexPermissions:
    return codex_permissions(mode, spec.nest_decides, spec.write_root, _sandboxed(spec))


def _sandboxed(spec: SessionSpec) -> bool:
    """Codex's sandbox refuses every git write, so a chat working alone, which must commit
    its work, runs without it (B177.2, the user's choice)."""
    return spec.sandbox and not spec.alone


def _served(spec: SessionSpec) -> dict[str, tuple[AgentTool, ...]]:
    """Nest's MCP servers for the run, named as Claude's runs have them (`claude_tools`)."""
    return {TOOL_SERVER: spec.tools, NEST_SERVER: spec.nest_tools}


def _own_server(tools: ToolHost) -> JsonObject:
    """The thread config entry of the run's own tools (a pixie's), for its subagents' roles."""
    key = f"mcp_servers.{TOOL_SERVER}"
    return {name: entry for name, entry in tools.config().items() if name == key}


def _tools_hint(spec: SessionSpec) -> str:
    """A line naming the run's Nest tools, which the model may not find among the user's
    many MCP tools on its own; empty without any.
    """
    groups = [
        ", ".join(f"mcp__{server}__{tool.name}" for tool in tools) + f" (the {server} server)"
        for server, tools in _served(spec).items()
        if tools
    ]
    if not groups:
        return ""
    return f"Nest's tools for this chat are MCP tools: {' and '.join(groups)}."


def _agents_hint(spec: SessionSpec) -> str:
    """How the run's agent calls the pixies it may call as Codex's own subagents (B112):
    Codex spawns agents only when asked to, and a mention by @slug is such a request.
    """
    rules = spec.call_rules
    callable_ = [slug for slug in spec.subagents if rules is None or slug in rules.main]
    if not callable_:
        return ""
    return AGENTS_HINT.format(roles=", ".join(callable_))


def _nest_servers(spec: SessionSpec) -> frozenset[str]:
    return frozenset(name for name, tools in _served(spec).items() if tools)


async def _folder_skills(rpc: CodexRpc, spec: SessionSpec) -> list[tuple[str, bool]]:
    """The skills Codex finds for the run's folder, by name with whether they are on; only
    asked when a skill list limits the run or a pixie it calls.
    """
    if not spec.skills and not any(sub.skills for sub in spec.subagents.values()):
        return []
    response = await rpc.request("skills/list", {"cwds": [str(spec.cwd)]})
    found: list[tuple[str, bool]] = []
    for entry in items(response.get("data")):
        for skill in items(obj(entry).get("skills")):
            name = text(obj(skill).get("name"))
            if name:
                found.append((name, obj(skill).get("enabled") is not False))
    return found


async def _ask_before_mcp_tools(rpc: CodexRpc, spec: SessionSpec) -> JsonObject:
    """A guarded run's overrides that make Codex ask before every tool of the user's own MCP
    servers, so each call comes to Nest, which declines git writes (`CodexApprovals`): every
    server's default and each tool the user set to run without asking. Nest's own servers,
    which replace same-named ones, and names Codex would refuse are left out.
    """
    response = await rpc.request("config/read", {"cwd": str(spec.cwd)})
    servers = obj(obj(response.get("config")).get("mcp_servers"))
    own = _nest_servers(spec)
    config: JsonObject = {}
    for name, entry in servers.items():
        if name in own or not _CONFIG_NAME.fullmatch(name):
            continue
        config[f"mcp_servers.{name}.default_tools_approval_mode"] = ASK
        for tool in obj(obj(entry).get("tools")):
            if _CONFIG_NAME.fullmatch(tool):
                config[f"mcp_servers.{name}.tools.{tool}.approval_mode"] = ASK
    return config


async def _push_block_env(spec: SessionSpec, path: str | None) -> dict[str, str]:
    """A guarded run's push block for its own programs (`push_block`)."""
    if not spec.guard_git:
        return {}
    block: PushBlock = await push_block((spec.cwd, *spec.extra_dirs))
    return block.env(path)


async def _subagent_hook(spec: SessionSpec) -> tuple[str, ...]:
    """Codex's own PreToolUse hook for a chat that may push but whose subagents may not
    (B127); a guarded run asks Nest about every command instead.
    """
    if spec.guard_git or not spec.guard_subagents:
        return ()
    return subagent_hook_args(await asyncio.to_thread(helpers))


def _thread_config(spec: SessionSpec, block_env: Mapping[str, str]) -> JsonObject:
    """Config overrides for the thread, as `-c key=value` would give them. A guarded run's
    commands also get its push block (D160), and every run's commands its folder's ports
    (B108), whatever the user's shell environment policy leaves out.
    """
    config: JsonObject = {}
    env: dict[str, JsonValue] = {**spec.env, **block_env}
    if env:
        config["shell_environment_policy.set"] = env
    if spec.compact_at is not None:
        # Codex's own size to compact at, which it caps at 90% of the model's window (B146).
        config["model_auto_compact_token_limit"] = spec.compact_at
    return config


def _input(user_input: UserInput) -> list[JsonValue]:
    message = with_files(user_input.text, user_input.files)
    parts: list[JsonValue] = [
        {"type": "image", "url": f"data:{image.media_type};base64,{image.data}"}
        for image in user_input.images
    ]
    parts.append({"type": "text", "text": message, "text_elements": []})
    return parts
