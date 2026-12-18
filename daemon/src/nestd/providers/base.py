"""Provider-neutral agent types, so engines other than Claude (Codex) can plug in later."""

from collections.abc import Awaitable, Callable, Iterable, Mapping
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Literal, Protocol, get_args

from pydantic import BaseModel, Field, JsonValue, computed_field

from nestd.config.models import Effort, PermissionMode
from nestd.local.run import LocalRun


class TextBlock(BaseModel):
    type: Literal["text"] = "text"
    text: str


class ThinkingBlock(BaseModel):
    type: Literal["thinking"] = "thinking"
    # Empty when the engine left the thinking out (redacted or omitted).
    text: str
    # From the block's start to its end in the engine's stream; None when unknown (D045).
    duration_ms: int | None = None


class ToolUseBlock(BaseModel):
    type: Literal["tool_use"] = "tool_use"
    id: str
    name: str
    input: dict[str, JsonValue]


class ResultImage(BaseModel):
    """An image a tool returned, kept as a session attachment the clients fetch (B59)."""

    attachment_id: str
    media_type: str


class ImageData(BaseModel):
    """An image as the engine returned it in a tool result: its base64 data."""

    media_type: str
    data: str


def _no_images(images: list[ResultImage]) -> bool:
    return not images


def _none(value: object) -> bool:
    return value is None


def _false(value: object) -> bool:
    return value is False


class ToolResultBlock(BaseModel):
    type: Literal["tool_result"] = "tool_result"
    tool_use_id: str
    content: str
    is_error: bool = False
    # Images in the result (a Read of a PNG, a screenshot tool) once the session stored
    # them (B59); left out of the payload when there are none.
    images: list[ResultImage] = Field(default_factory=list[ResultImage], exclude_if=_no_images)
    # The images as the engine returned them, until the session stores them; never sent.
    image_data: list[ImageData] = Field(default_factory=list[ImageData], exclude=True)


type MessageBlock = TextBlock | ThinkingBlock | ToolUseBlock | ToolResultBlock

# What the engine notes in its transcript besides messages: the context was compacted or
# cleared, it switched to a fallback model, or it retries a failed API request.
# `command_output`: what a local slash command (/cost, /context...) answered, without the model.
# `files_restored`: the user restored files to before one of their messages (IMP-02).
type NoticeKind = Literal[
    "compacted",
    "cleared",
    "model_fallback",
    "api_retry",
    "command_output",
    "files_restored",
    # Nest has the local model's app load it with enough context before the run (B106).
    "loading_model",
    # A chat cut off by a restart waits for the user, with the reason (B177.1).
    "carry_on",
]


class TokenUsage(BaseModel):
    """Tokens one turn used; components the engine did not report count as zero."""

    input_tokens: int = 0
    output_tokens: int = 0
    cache_creation_input_tokens: int = 0
    cache_read_input_tokens: int = 0


class ResultInfo(BaseModel):
    """The end of one turn."""

    is_error: bool
    subtype: str
    duration_ms: int
    num_turns: int
    errors: list[str]
    tokens: TokenUsage = Field(default_factory=TokenUsage)
    # The model that answered, as the engine names it; None when it did not say.
    model: str | None = None


class HookOutput(BaseModel):
    """What a hook from the user's setup said when it finished, for the transcript (B59)."""

    hook_id: str | None = None
    # The hook's event and what it matched, such as `PostToolUse:Edit`.
    hook_name: str
    # The event, such as `PreToolUse`, `PostToolUse`, `Stop` or `SessionStart`.
    hook_event: str
    outcome: Literal["success", "error", "cancelled"]
    exit_code: int | None = None
    # The message the hook has for the user (its JSON `systemMessage`).
    system_message: str | None = None
    # What else it printed for the user: its plain output, or why it failed.
    output: str | None = None


class UsageWindow(BaseModel):
    utilization: float
    resets_at: datetime | None


_WEEK = 7 * 24 * 60


def window_label(minutes: int | None) -> str:
    """A window's name from its length, as clients show it: "5 hour", "Weekly", "30 day"."""
    if minutes is None:
        return "Usage"
    if minutes == _WEEK:
        return "Weekly"
    if minutes % (24 * 60) == 0:
        return f"{minutes // (24 * 60)} day"
    if minutes % 60 == 0:
        return f"{minutes // 60} hour"
    return f"{minutes} minute"


class EngineWindow(UsageWindow):
    """A usage window an engine reports by its length (B91: Codex's plan windows)."""

    # None when the engine left the length out.
    minutes: int | None

    @computed_field
    @property
    def label(self) -> str:
        return window_label(self.minutes)


class ScopedWindow(UsageWindow):
    """One of Claude's weekly windows for one model, such as Fable's, or for one kind of
    use (B161), named as Claude Code names it.
    """

    label: str
    # Its length when the engine says it; Claude's are all weekly (B177.0.2: Antigravity's
    # model groups, each with a weekly and a five-hour one).
    minutes: int | None = None

    @property
    def name(self) -> str:
        return scoped_name(self.label, self.minutes)


SCOPED_PREFIX = "scoped:"
# Between a per-model window's label and its length in its key.
_LENGTH_MARK = "|"


def scoped_name(label: str, minutes: int | None = None) -> str:
    """The key a per-model window is kept under: "scoped:Fable", or with its length when
    the engine gives it, "scoped:Gemini Models|300"."""
    length = "" if minutes is None else f"{_LENGTH_MARK}{minutes}"
    return f"{SCOPED_PREFIX}{label}{length}"


def scope_of(name: str) -> str | None:
    """The label in a per-model window's key; None for an account's own window."""
    if not name.startswith(SCOPED_PREFIX):
        return None
    return name.removeprefix(SCOPED_PREFIX).split(_LENGTH_MARK, 1)[0]


class BankedCredit(BaseModel):
    """One of Codex's banked resets (B98): it resets the account's limits when used."""

    id: str
    title: str | None
    description: str | None
    # None when it does not expire.
    expires_at: datetime | None


class BankedResets(BaseModel):
    """The resets a Codex account has banked (B98)."""

    available: int
    # None until the details were read; only the ones still available.
    credits: list[BankedCredit] | None = None


class UsageInfo(BaseModel):
    """Subscription usage: Claude's five-hour and seven-day windows, when reported; another
    engine's windows by length in `windows` (B91).
    """

    five_hour: UsageWindow | None
    seven_day: UsageWindow | None
    # The engine whose subscription it is (B91): Claude's, or Codex's ChatGPT plan.
    provider: str = "claude"
    # Every window of an engine that does not name them as Claude does, shortest first.
    windows: list[EngineWindow] = Field(default_factory=list[EngineWindow])
    # Codex's banked resets, read with its windows (B98); never in the usage events.
    banked: BankedResets | None = Field(default=None, exclude=True)
    # Every Claude window the plan has, as read from Claude Code (B142): one left out is
    # gone, where a turn's report may leave out windows that did not change.
    complete: bool = Field(default=False, exclude=True)
    # Claude's per-model weekly windows (B161); never in the usage events, whose payload
    # the usage warnings and older clients read as before.
    scoped: list[ScopedWindow] = Field(default_factory=list[ScopedWindow], exclude=True)
    # The windows a complete report named without a number (B161): each keeps its last one.
    unread: frozenset[str] = Field(default=frozenset[str](), exclude=True)


# The usage window whose limit was reached (B78), as the engine names it.
type LimitWindow = Literal[
    "five_hour", "seven_day", "seven_day_opus", "seven_day_sonnet", "overage"
]
LIMIT_WINDOWS: frozenset[str] = frozenset(get_args(LimitWindow.__value__))


class LimitHit(BaseModel):
    """The subscription's usage limit was reached during the run (B78). The engine says so
    with an event that may name the window and its reset time, and the message it cuts
    off carries a rate limit error (`cut_off`); either may come first.
    """

    window: LimitWindow | None = None
    resets_at: datetime | None = None
    cut_off: bool = False

    def merged(self, earlier: "LimitHit | None") -> "LimitHit":
        """This report with what an earlier one of the same turn knew and this one does not."""
        if earlier is None:
            return self
        return LimitHit(
            window=self.window or earlier.window,
            resets_at=self.resets_at or earlier.resets_at,
            cut_off=self.cut_off or earlier.cut_off,
        )


class AgentTask(BaseModel):
    """A step in the life of a task the engine runs beside the turn: a subagent or a command.

    A background task's tool call returns at once; its real end arrives later as `finished`.
    """

    task_id: str
    # started; backgrounded (a foreground task moved to the background); finished.
    phase: Literal["started", "backgrounded", "finished"]
    # The tool call that started it (an Agent or Bash call), when the engine says.
    tool_use_id: str | None = None
    # The engine's kind of task, such as `local_agent` or `local_bash`.
    task_type: str | None = None
    description: str | None = None
    # Started in the background rather than blocking its tool call.
    background: bool = False
    # How a finished task ended.
    status: Literal["completed", "failed", "stopped"] | None = None
    # A finished subagent's report, when the engine's notification has one (B46); left out
    # of the event otherwise.
    summary: str | None = Field(default=None, exclude_if=_none)
    # A subagent that finished while tasks it started still run is only waiting for them:
    # the engine resumes it when they end, and it finishes again later.
    waiting: bool = Field(default=False, exclude_if=_false)


class PlanStep(BaseModel):
    """One step of an engine's own task list (B112)."""

    text: str
    status: Literal["pending", "in_progress", "completed"]


class SlashCommand(BaseModel):
    """A command the user can type as "/name": built in, from the user's setup, or a skill."""

    name: str
    description: str | None = None
    argument_hint: str | None = None


class AgentInfo(BaseModel):
    """A subagent type the engine offers."""

    name: str
    description: str | None = None


class CommandCatalog(BaseModel):
    """The slash commands and agents of a run, sorted by name."""

    commands: list[SlashCommand] = Field(default_factory=list[SlashCommand])
    agents: list[AgentInfo] = Field(default_factory=list[AgentInfo])
    # Names only, completing the known list rather than replacing it.
    partial: bool = False


class ContextUsage(BaseModel):
    """How full the agent's context window is."""

    # Percent of the limit used, 0 to 100.
    percent: float
    used: int
    limit: int


class ModelOption(BaseModel):
    """A model the engine offers, in the engine's own order (D038)."""

    # What a session's `model` is set to, such as "default", "opus" or "claude-opus-4-8".
    value: str
    display_name: str
    description: str
    # The thinking levels the model takes; empty when it takes none (Haiku).
    effort_levels: list[str] = Field(default_factory=list[str])
    supports_effort: bool = False
    # Whether the model can run in the `auto` permission mode (IMP-06).
    supports_auto_mode: bool = False
    # The model id the engine resolves `value` to, such as "claude-opus-5-5" for "opus".
    resolved_model: str | None = None
    # The thinking level Claude Code uses for this model when none is chosen, from your
    # Claude Code settings (IMP-07); None when they set none. Read when served, not stored.
    claude_code_effort: str | None = None
    # Runs on the user's own server, though the engine lists it with its hosted models.
    # Worked out when served, not stored.
    local: bool = False


class AccountInfo(BaseModel):
    """Who the engine is signed in as. The email is shown only when the user asks."""

    display_name: str | None = None
    email: str | None = None
    # A readable plan name, such as "Claude Max".
    plan: str | None = None
    organization: str | None = None


class EngineDetails(BaseModel):
    """What the engine reports about itself when it starts; a part it left out is None."""

    models: list[ModelOption] | None = None
    account: AccountInfo | None = None


@dataclass(frozen=True)
class McpServer:
    """An MCP server (or claude.ai connector) the agent's engine loaded, with its status."""

    name: str
    status: str
    # Why it failed, when the engine says.
    error: str | None = None


class ToolRefusedError(Exception):
    """A Nest tool declined the call; the agent sees the message as the tool's error."""


@dataclass(frozen=True)
class ToolResult:
    """What a Nest tool returns when the agent should also see pictures, such as a
    screenshot of the app it uses (B150)."""

    text: str
    # PNG images.
    images: tuple[bytes, ...] = ()


@dataclass(frozen=True)
class AgentTool:
    """A tool the daemon offers the agent in-process, such as a pixie's memory (D072)."""

    name: str
    description: str
    # JSON Schema of the input object.
    schema: dict[str, JsonValue]
    # Returns what the agent sees; raises ToolRefusedError to refuse.
    handler: Callable[[dict[str, JsonValue]], Awaitable[str | ToolResult]]


@dataclass(frozen=True)
class Subagent:
    """A subagent the run's agent can call by name, such as a pixie (B40). Left out
    (None or empty): the calling chat's model and thinking, and every skill and tool.
    """

    description: str
    prompt: str
    permission_mode: PermissionMode
    model: str | None = None
    effort: Effort | None = None
    skills: tuple[str, ...] = ()
    # Permission rules for tools it never gets.
    disallowed_tools: tuple[str, ...] = ()


# The tools that call a subagent; "Task" is the name in older Claude Code versions.
AGENT_TOOLS = frozenset({"Agent", "Task"})
# Nest's tool that calls a pixie as a session of its own and returns its report, where it
# or the calling run is on an engine without Nest-defined subagents (B91). Its input
# names the pixie by slug as `pixie`.
CALL_PIXIE_TOOL = "call_pixie"

# The file tools, as Claude Code names them; every engine's file edits are shown under these
# names, with the file in `file_path` (`notebook_path` for a notebook).
FILE_EDIT_TOOLS = ("Edit", "Write", "MultiEdit", "NotebookEdit")


@dataclass(frozen=True)
class CallRules:
    """Which agents of a run may call which pixies as subagents (B70). Ordinary subagents
    are never limited.
    """

    # The subagent names that are pixies.
    pixies: frozenset[str] = frozenset()
    # The pixies the run's main agent may call.
    main: frozenset[str] = frozenset()
    # By pixie, the pixies it may call: only a team's leader has any, its own members.
    leaders: Mapping[str, frozenset[str]] = field(default_factory=dict[str, frozenset[str]])

    def may_call(self, caller: str | None, target: str) -> bool:
        """`caller` is None for the main agent, else the calling subagent's name."""
        if target not in self.pixies:
            return True
        allowed = self.main if caller is None else self.leaders.get(caller, frozenset())
        return target in allowed


@dataclass(frozen=True)
class RunAccount:
    """The account an engine process starts on (B98)."""

    id: str
    # What points the engine at the account's profile folder (CLAUDE_CONFIG_DIR, or
    # CODEX_HOME and CODEX_SQLITE_HOME); empty for the first account, run as without Nest.
    env: Mapping[str, str] = field(default_factory=dict[str, str])


@dataclass(frozen=True)
class SessionSpec:
    cwd: Path
    # None passes no mode, so Claude Code's own setting (`defaultMode`) applies (IMP-06).
    permission_mode: PermissionMode | None
    model: str | None = None
    effort: Effort | None = None
    # How many tokens the context holds before the engine compacts it by itself; None
    # leaves it to the engine (B146).
    compact_at: int | None = None
    # The engine's own session id to continue a previous conversation.
    resume_id: str | None = None
    extra_dirs: tuple[Path, ...] = ()
    system_prompt_append: str | None = None
    # Nest tools for this run, served in-process (D072).
    tools: tuple[AgentTool, ...] = ()
    # Nest tools of every chat and pixie run, such as the artifact tools (B79), served
    # in-process as their own server. Unlike `tools` its subagents may use them too.
    nest_tools: tuple[AgentTool, ...] = ()
    # When set, file edits outside this folder are denied, in every permission mode.
    write_root: Path | None = None
    # Tools the run never gets, such as the edit tools of a called pixie with read access
    # (B112). Engines without such tools rely on `write_root` instead.
    disallowed_tools: tuple[str, ...] = ()
    # Claude Code skill names for this run; empty leaves Claude Code's default (all).
    skills: tuple[str, ...] = ()
    # Subagents by the name the agent calls them with; fixed for the run's life (B40).
    subagents: Mapping[str, Subagent] = field(default_factory=dict[str, Subagent])
    # Which agents may call which pixies among the subagents; None guards no calls (B70).
    call_rules: CallRules | None = None
    # Pushes and pull request writes blocked for the whole run (D013, D160): pixie chats,
    # habit runs, chats a pixie started and Autopilot, while the user has not let agents
    # push. Commits stay allowed and every run keeps the user's login.
    guard_git: bool = True
    # The same for the run's subagents only, pixies or not, while the user has not let
    # agents push. A normal chat itself pushes when asked (B127).
    guard_subagents: bool = True
    # Removing a worktree is blocked, whether or not agents may push (Autopilot).
    guard_worktrees: bool = False
    # With `resume_id`: load the conversation only up to and including this entry, into a
    # new engine session (a fork), leaving the resumed one as it was (B59).
    resume_at: str | None = None
    # With `resume_at`: the user message whose turn the cut drops. The engine refuses the
    # resume when anything after `resume_at` is not that turn's (B59).
    drops_turn: str | None = None
    # The engine's active account when the run opens (B98); None runs as without accounts.
    account: RunAccount | None = None
    # A run on a local model goes to its server, for this run only (B106).
    local: LocalRun | None = None
    # Added to the agent's own environment, so what it starts sees them too, such as its
    # folder's ports (B108).
    env: Mapping[str, str] = field(default_factory=dict[str, str])
    # False: a one-off run the engine keeps no history of, so it never shows in Claude
    # Code's or Codex's own chat lists (B115's performance check).
    keep_history: bool = True
    # A turn of Nest's own on untrusted text (B149): no tools at all and none of the user's
    # settings, MCP servers, plugins or skills, so nothing the text says can act. Only an
    # engine that reports `review_guide` supported honours it.
    bare: bool = False
    # A side chat's run (B177.8.5): it may only read files inside these folders; commands,
    # edits, web fetches and searches, MCP tools and subagents are refused in every mode.
    # Only an engine that reports `side_chat` supported honours it.
    read_roots: tuple[Path, ...] = ()
    # The run's commands run in the engine's own sandbox, whatever its mode (B177.2). Off
    # leaves it to the engine's own settings. Only an engine that reports `sandbox`
    # supported honours it.
    sandbox: bool = False
    # The chat works without the user: a pixie's, Autopilot's, or one a trigger, client or
    # another chat started. Codex keeps such runs out of its sandbox, which refuses commits.
    alone: bool = False
    # The engine suggests the user's next message after each turn, if it can (B179):
    # chats someone types in, while the user has suggestions on.
    suggest_replies: bool = False

    @property
    def nest_decides(self) -> bool:
        """Whether every command and MCP call must come to Nest, which refuses what is
        blocked, on engines without hooks.
        """
        return self.guard_git or self.guard_worktrees


@dataclass(frozen=True)
class ImageInput:
    media_type: str
    data: str  # base64


@dataclass(frozen=True)
class FileInput:
    """An attachment other than an image; the agent reads it from its absolute path."""

    path: Path
    media_type: str


@dataclass(frozen=True)
class UserInput:
    text: str
    images: tuple[ImageInput, ...] = ()
    files: tuple[FileInput, ...] = ()


def with_files(text: str, files: Iterable[FileInput]) -> str:
    """The message with its files listed by path, which is how Claude Code itself passes
    a file: the agent opens it with its own tools (B144).
    """
    lines = [
        f"- {file.path} (a video, which you cannot watch)"
        if file.media_type.startswith("video/")
        else f"- {file.path}"
        for file in files
    ]
    if not lines:
        return text
    listing = "\n".join(lines)
    return f"{text}\n\nAttached files:\n{listing}"


@dataclass(frozen=True)
class PermissionRequest:
    tool_name: str
    tool_input: dict[str, JsonValue]
    # The engine's own sentence for the prompt, when it provides one.
    title: str | None = None
    # Why the engine asks, such as a hook's reason or the path outside the allowed folders.
    reason: str | None = None
    # What "Always allow" allows, in words such as `Bash(npm test:*)`: the rule the engine
    # suggests, else that exact call (B59). None when a provider has no rule to offer, and
    # "always" then allows the tool by name (IMP-06).
    always_rule: str | None = None
    # The engine's id of the subagent that asks, as its task id; None for the main agent.
    agent_id: str | None = None


@dataclass(frozen=True)
class PermissionDecision:
    behavior: Literal["allow", "deny"]
    message: str | None = None
    # The user chose "Always allow": the engine applies the rules it suggested.
    always: bool = False


@dataclass(frozen=True)
class QuestionOption:
    label: str
    description: str | None = None
    # The option the agent prefers.
    recommended: bool = False


@dataclass(frozen=True)
class Question:
    question: str
    header: str | None
    options: tuple[QuestionOption, ...]
    multi_select: bool


@dataclass(frozen=True)
class QuestionRequest:
    """Questions the agent asks the user, each answered with an option or free text."""

    questions: tuple[Question, ...]
    tool_use_id: str | None = None
    # The subagent that asks, as in `PermissionRequest`.
    agent_id: str | None = None


@dataclass(frozen=True)
class QuestionAnswer:
    # Question text to the answer; None when the user dismissed the questions.
    answers: dict[str, str] | None
    message: str | None = None


@dataclass(frozen=True)
class PlanRequest:
    """The agent finished a plan in plan mode and asks to start working on it."""

    plan: str
    tool_use_id: str | None = None
    # The subagent that asks, as in `PermissionRequest`.
    agent_id: str | None = None


@dataclass(frozen=True)
class PlanDecision:
    approved: bool
    # The permission mode the agent continues in after an approval.
    mode: PermissionMode | None = None
    # What the agent is told when the plan is not approved.
    message: str | None = None


class RewindResult(BaseModel):
    """Restoring files to before a user message, previewed or done (IMP-02)."""

    can_rewind: bool
    files_changed: list[str] = Field(default_factory=list[str])
    insertions: int = 0
    deletions: int = 0
    # Why the files cannot be restored, in the engine's words.
    error: str | None = None


@dataclass(frozen=True)
class ForkPoint:
    """Where a conversation is cut to before one of its user messages (B59)."""

    # The engine's last transcript entry to keep; None when the message began the
    # conversation, so nothing is kept. `HISTORY_CUT` for an engine that cannot cut it.
    keep_through: str | None


# The cut of an engine that cannot cut its own conversation (ACP, D174): a new engine
# session whose first message carries the chat's kept part (`sessions.history`).
HISTORY_CUT = "nest:history"


class ApprovalHandler(Protocol):
    """Where an agent run takes what needs the user: tool permissions, questions and plans."""

    async def decide(self, request: PermissionRequest) -> PermissionDecision: ...

    async def ask(self, request: QuestionRequest) -> QuestionAnswer: ...

    async def review_plan(self, request: PlanRequest) -> PlanDecision: ...


class ProviderEventSink(Protocol):
    """Where a running agent reports everything it does, for the whole life of the run.

    Output can arrive without a user message: an agent may start a turn on its own, for
    example when a background task it launched finishes. `result` ends every turn.
    """

    async def message(self, blocks: list[MessageBlock], parent_tool_use_id: str | None) -> None: ...

    async def folder_changed(self, folder: Path, *, removed: bool) -> None:
        """The main agent moved to `folder` with an engine tool of its own; `removed` when
        the worktree it left went with that.
        """
        ...

    async def text_delta(self, text: str) -> None: ...

    async def thinking(self, active: bool) -> None:
        """The main agent started (True) or finished (False) a thinking block (D045)."""
        ...

    async def thinking_delta(self, text: str, parent_tool_use_id: str | None) -> None:
        """Thinking text as it is written, by the main agent or a subagent (B59)."""
        ...

    async def subagent_delta(self, text: str, parent_tool_use_id: str) -> None:
        """A subagent's text as it is written, under the tool call that started it (B59)."""
        ...

    async def hook(self, output: HookOutput) -> None:
        """A hook finished with something to show the user, even between turns (B59)."""
        ...

    async def result(self, info: ResultInfo) -> None: ...

    async def suggestion(self, text: str) -> None:
        """The engine's guess at the user's next message, after a turn (B179)."""
        ...

    async def usage(self, info: UsageInfo) -> None: ...

    async def subagent_usage(
        self, message_id: str, tokens: TokenUsage, model: str | None = None
    ) -> None:
        """The tokens of a subagent's API reply, `message_id`, even after the turn (B84),
        and the model that wrote it.

        Each message of a reply reports it again; the latest counts replace the earlier.
        """
        ...

    async def limit_hit(self, hit: LimitHit) -> None:
        """The usage limit was reached: the engine refuses requests until it resets (B78)."""
        ...

    async def provider_session_id(self, session_id: str) -> None: ...

    async def connectors(self, servers: list[McpServer]) -> None:
        """The MCP servers the engine loaded for this run, reported when it starts.

        Most are still connecting then; `AgentRun.connector_statuses` has the settled ones.
        """
        ...

    async def commands(self, catalog: CommandCatalog) -> None:
        """The slash commands and agents the run offers, reported when it starts."""
        ...

    async def engine_details(self, details: EngineDetails) -> None:
        """The models and account the engine reported when the run started (D038)."""
        ...

    async def background_tasks(self, running: int) -> None:
        """How many background tasks the agent has running, reported when it changes."""
        ...

    async def plan(self, steps: list[PlanStep], parent_tool_use_id: str | None) -> None:
        """The whole task list of the main agent, or of the subagent the tool call
        `parent_tool_use_id` started, as an engine's own plan reports it (B112): Codex's
        plan updates and ACP's `plan`, the equivalent of Claude Code's task list.
        """
        ...

    async def task(self, update: AgentTask) -> None:
        """A task started, moved to the background or finished, even between turns.

        Tasks still running when the run ends are reported finished as `stopped`.
        """
        ...

    async def stopped(self, error: str) -> None:
        """The agent process ended on its own; the run is unusable and already closed."""
        ...

    async def notice(self, kind: NoticeKind, text: str) -> None:
        """Something the engine notes in its transcript, in words for the user."""
        ...

    async def permission_mode(self, mode: PermissionMode) -> None:
        """The engine reported its permission mode: at a turn's start, or a switch it made."""
        ...

    async def checkpoint(self, checkpoint_id: str) -> None:
        """The engine took the user message just sent, under this id: files can be
        restored to how they were before it (IMP-02).
        """
        ...

    async def message_taken(self, message_id: str, checkpoint_id: str) -> None:
        """The engine read a message written into the running turn (`AgentRun.steer`): at
        a step of that turn, or as the start of its next one. `checkpoint_id` is its id
        in the engine's transcript (B59).
        """
        ...


class AgentRun(Protocol):
    """A live agent process for one session."""

    # Whether messages can be written into a running turn (`steer`); a provider that
    # cannot gets them after the turn instead (B59).
    steers: bool
    # Whether `steer(now=True)` hands a message to the main agent at once without
    # stopping the turn's tools or subagents, as Claude Code's own Send now does (B160).
    sends_now: bool
    # Whether the engine suggests the user's next message itself; Nest guesses one for the
    # others (B179, D250).
    suggests_replies: bool

    @property
    def names_chats(self) -> bool:
        """Whether the engine names its chats itself, read with `engine_title` (B125)."""
        ...

    async def engine_title(self, session_id: str) -> str | None:
        """The engine's own name for its session `session_id`; None until it has one."""
        ...

    @property
    def placeholder_title(self) -> bool:
        """Whether `engine_title` last found only the engine's placeholder: the engine may
        never name the chat, so Nest names it as for an engine without names (B177.0.2)."""
        ...

    async def send(self, user_input: UserInput) -> None:
        """Submit a user message; what the agent does comes through the sink."""
        ...

    async def steer(self, user_input: UserInput, message_id: str, *, now: bool = False) -> None:
        """Write a message into the running turn. The engine reads it at its next step
        (after a tool call) or, when the turn ends first, starts its next turn with it;
        either way the sink hears `message_taken(message_id, ...)` (B59). With `now`, on
        an engine that `sends_now`, it reads it at once instead (B160).
        """
        ...

    async def withdraw(self, message_id: str) -> bool:
        """Take back a steered message the engine has not read yet. False when it already
        has (or is about to): it will be or was echoed (B59).
        """
        ...

    async def interrupt(self) -> None: ...

    async def set_model(self, model: str | None) -> None: ...

    async def set_permission_mode(self, mode: PermissionMode) -> None: ...

    async def connector_statuses(self) -> list[McpServer]:
        """The live status of the run's MCP servers and connectors."""
        ...

    async def context_usage(self) -> ContextUsage | None:
        """How full the context window is now; None when the engine does not say."""
        ...

    async def rewind_files(self, checkpoint_id: str, dry_run: bool) -> RewindResult:
        """Restore the files the agent changed since the user message `checkpoint_id` to
        how they were before it, or with `dry_run` only say what that would change. The
        conversation stays as it is.
        """
        ...

    async def stop_task(self, task_id: str) -> bool:
        """Stop one running task (a background command or a subagent), named by its task
        id or the id of the tool call that started it, without stopping the turn; its end
        is reported as a task update. False when no such task runs (B59).
        """
        ...

    async def close(self) -> None:
        """Stop the agent and wait for its process (and its exit hooks) to finish."""
        ...


# What a provider's chats cannot do (B91): clients hide it, and the API refuses it with
# 409 `unsupported_feature`. `rewind` covers files and conversation, `withdraw` taking back
# a message written into the turn, `questions` the agent's questions to the user,
# `subagents` the pixies a chat calls, `nest_tools` Nest's in-process tools (artifacts),
# `task_list` Claude Code's task list and `pixies` running pixies on the provider.
type ProviderFeature = Literal[
    "rewind",
    "fork",
    "slash_commands",
    "stop_task",
    "withdraw",
    "plan_review",
    "questions",
    "subagents",
    "nest_tools",
    "task_list",
    "pixies",
    # The composer's `#` memory, which goes into CLAUDE.md, a file only Claude Code reads.
    "memory",
    # A pixie's own list of skills, which limits its runs to them: Claude's per run, Codex's
    # per thread (B112); an ACP engine is told the list in its prompt.
    "pixie_skills",
    # A chosen size the chat compacts at by itself, the engine's own setting (B146).
    "compact_window",
    # A review guide for a pull request, written by a run with every tool off (B149).
    "review_guide",
    # A side chat, whose run must be held to reading its chat's folders (B177.8.5).
    "side_chat",
    # The engine's own sandbox for a chat's commands, switched on by Nest (B177.2).
    "sandbox",
]


class AgentProvider(Protocol):
    @property
    def name(self) -> str: ...

    @property
    def unsupported(self) -> frozenset[ProviderFeature]:
        """The features its chats lack (B91); empty for Claude."""
        ...

    async def open(
        self, spec: SessionSpec, handler: ApprovalHandler, sink: ProviderEventSink
    ) -> AgentRun: ...

    async def fork_point(self, cwd: Path, session_id: str, message_id: str) -> ForkPoint | None:
        """Where the engine session `session_id`, run in `cwd`, is cut to before its user
        message `message_id` (a checkpoint id); None when its transcript lacks it (B59).
        """
        ...
