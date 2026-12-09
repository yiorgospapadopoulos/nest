from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum
from pathlib import Path
from typing import Annotated, Literal, cast

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    JsonValue,
    StringConstraints,
    field_validator,
    model_validator,
)

from nestd.autopilot.models import Autopilot, SetAutopilot
from nestd.config.models import CompactAt, Effort, ModelChoice, PermissionMode, SessionMode
from nestd.issues.models import IssueRef
from nestd.providers.base import ContextUsage, LimitWindow, RewindResult
from nestd.prs.models import MergeWhenReady, PrGuide, PrReview, PrStatus, Stack
from nestd.stuck.models import StuckFlag
from nestd.triggers.models import TriggerRef

# A pixie's chat has no project; its `repo` names the pixie instead (D072).
PIXIE_REPO_PREFIX = "pixie:"


def pixie_repo(pixie_id: str) -> str:
    return f"{PIXIE_REPO_PREFIX}{pixie_id}"


# A user message the daemon sends: to a pixie, the outcome of chats it started (B41) or a
# report one of its habit runs made (B42); to a chat going on after the usage limit reset
# with nothing queued, the message that lets Claude continue (`limit_resume`, B78); to a
# chat, the report of a pixie it called in the background (`pixie_result`, B112); to a
# chat on Autopilot, the message that keeps it going (`autopilot`).
# restart_resume: what Nest sends a chat to go on after a restart cut it off (B177.1).
type MessageOrigin = Literal[
    "report_back", "report", "limit_resume", "pixie_result", "autopilot", "restart_resume"
]


@dataclass(frozen=True)
class Sender:
    """Who a user message comes from besides the user: the pixie that sent it into the
    chat, or the daemon's report to a pixie (B41). Both None: the user. `extra` adds
    fields for clients to the message's event, such as the issue a chat started from or
    the review comments Nest sent (B101).
    """

    from_pixie: str | None = None
    origin: MessageOrigin | None = None
    extra: dict[str, JsonValue] | None = None

    def payload(self) -> dict[str, JsonValue]:
        return {"from_pixie": self.from_pixie, "origin": self.origin, **(self.extra or {})}


USER = Sender()


class TurnMark(BaseModel):
    """Where a running turn's work is measured from, and the file checkpoint it counts for;
    `first` while that checkpoint has no paths recorded yet (B159 R10).
    """

    event_id: int
    commit: str
    folder: Path
    first: bool
    # UTC epoch seconds when this turn started, for overlap detection (B177.3).
    started_at: float | None = None
    # The chat's newest event when the turn started: the file edits its engine reports
    # after it are this turn's (B177.3.1). None on a mark from before B177.3.1.
    from_event: int | None = None


class TurnFileChange(BaseModel):
    """One file that changed in an in-place folder during a chat's turn (B177.3). The
    change is the chat's own when its engine reported editing the file (`reported`); else
    it may be anyone's who was working there then (B177.3.1). `session_id` is None once the
    chat was closed, archived or deleted.
    """

    id: int = 0
    session_id: str | None
    event_id: int
    folder: Path
    path: str
    started_at: float
    ended_at: float
    before_oid: str
    after_oid: str
    head_commit: str = ""
    reported: bool = False
    # The turn's content of the path is committed: kept only to know the chat's work on it
    # landed (B177.3.1).
    landed: bool = False


class SharedFileClaim(BaseModel):
    """The user's per-file choice of which chat takes a shared file (B177.3)."""

    folder: Path
    path: str
    session_id: str
    content_oid: str
    head_commit: str = ""
    claimed_at: float


class SharedFilePeer(BaseModel):
    """Who else changed a file: another open chat, the user (`you`: Nest saw the change
    while no chat was working there), or someone Nest cannot name (`unknown`: a change from
    before Nest kept track, or from a chat that is closed now; B177.3.1).
    """

    kind: Literal["chat", "you", "unknown"] = "chat"
    session_id: str | None = None
    title: str


class SharedRewindFile(BaseModel):
    """A file a rewind would restore that another chat or the user also edited (B177.3)."""

    path: str
    others: list[SharedFilePeer]


class LimitPause(BaseModel):
    """A chat paused at the subscription's usage limit (B78): messages wait in its queue
    until `resume_at`, when the daemon goes on with them.
    """

    # The window whose limit was reached; None when the engine did not say.
    window: LimitWindow | None
    # When the engine said the limit resets; None when it did not say.
    resets_at: datetime | None
    # When the daemon goes on: a margin after the reset, or a fixed delay when unknown.
    resume_at: datetime
    since: datetime


class SessionState(StrEnum):
    STARTING = "starting"  # creating the worktree and running setup
    RUNNING = "running"  # a turn is in progress
    WAITING = "waiting"  # a permission prompt is pending
    IDLE = "idle"  # the turn finished; waiting for the user
    INTERRUPTED = "interrupted"  # a turn was cut off by an interrupt or a daemon restart
    FAILED = "failed"  # setup or the agent failed
    CLOSED = "closed"


IN_FLIGHT = (SessionState.STARTING, SessionState.RUNNING, SessionState.WAITING)


class NewSession(BaseModel):
    repo: str
    title: str
    # `title` is the quick name, kept for commits and notifications, and clients leave the
    # name blank until the engine's own replaces it or none comes (B125).
    title_pending: bool = False
    prompt: str
    mode: SessionMode
    cwd: Path | None
    model: str | None
    effort: Effort | None
    permission_mode: PermissionMode
    # Where the engine compacts the chat by itself; None: the engine's own (B146).
    compact_at: CompactAt | None = None
    # Its commands run in the engine's own sandbox (B177.2); set when the chat is created,
    # from the `[agents] sandbox` setting or the pixie's switch, and by the chat's switch.
    sandbox: bool = False
    # True while the mode is Claude Code's own (its `defaultMode`) and the engine has not
    # reported it yet: `permission_mode` holds "default" until then and runs open without
    # a mode (IMP-06).
    follows_claude_code_mode: bool = False
    # The engine the chat runs on, such as "claude" or "codex" (B91).
    provider: str
    # The commit the session's work is compared with: the worktree's base, or HEAD when an
    # in-place session started.
    base_ref: str | None = None
    # Set for a pixie's chat (D072); such sessions are not listed with a project's chats.
    pixie_id: str | None = None
    # The pixie that started this chat with its tools, and the batch of chats it started
    # in that turn until their report went back to it (B41).
    started_by_pixie: str | None = None
    pixie_batch: str | None = None
    # The chat that started this one with its start_chat tool (B177.8.1). `pixie_batch` is
    # then set while this chat's own report waits to go back to that chat.
    started_by_session: str | None = None
    # Set for a habit run's session (B42): it has the pixie's `pixie_id` but is not its chat.
    habit_run_id: str | None = None
    # Set for a pixie called from the chat `called_by` (B91): it has the called pixie's
    # `pixie_id`, runs in the caller's folder and ends with its first turn, its report.
    called_by: str | None = None
    # The GitHub issue a project chat was started from (B101).
    issue: IssueRef | None = None
    # The project's GitHub trigger that started the chat, and the event (B148).
    started_by_trigger: TriggerRef | None = None
    # The outside client that started the chat through Nest's API, such as "claude_code"
    # (B151); guarded like a trigger's chat.
    started_by_client: str | None = None
    # A chat that outlives its worktree (B119): merging leaves it open, deleting it keeps
    # its worktrees, and its agent moves it between worktrees with its tool. Set when a
    # chat is created, never on a pixie's chat, a habit run or a chat a pixie, a GitHub
    # trigger or an outside client started.
    movable: bool = False


# What became of a worktree the chat left (B119).
type EarlierState = Literal["kept", "deleted"]


class EarlierWorktree(BaseModel):
    """A worktree a chat worked in before it moved (B119)."""

    path: Path
    branch: str | None
    base_ref: str | None
    started_at: datetime
    ended_at: datetime
    state: EarlierState


class WorktreeChange(BaseModel):
    """What a chat's worktree tool recorded for the end of the turn (B119)."""

    action: Literal["remove", "new", "back"]
    # The worktree to remove or go back to; None going back to the project folder.
    path: Path | None = None
    # A new worktree's branch and starting commit; None chooses them as for a new chat.
    branch: str | None = None
    base: str | None = None
    # The branch to delete with the removed worktree, when git finds it merged.
    delete_branch: str | None = None
    # The called pixie's session that recorded it, on its caller (B127).
    by: str | None = None
    # What the user agreed to lose with a removal (B141): files and commit shas. Anything
    # more when it applies keeps the worktree.
    confirmed_files: list[str] = Field(default_factory=list[str])
    confirmed_commits: list[str] = Field(default_factory=list[str])


class PendingWorktree(BaseModel):
    """The changes a turn recorded, applied in order at its end (B119)."""

    changes: list[WorktreeChange]


class Session(NewSession):
    id: str
    state: SessionState
    worktree_path: Path | None
    branch: str | None
    provider_session_id: str | None
    created_at: datetime
    updated_at: datetime
    last_error: str | None
    # Set by the daemon's git actions after the user approves the work.
    commit_sha: str | None = None
    pr_url: str | None = None
    # Tools the user allowed for the rest of the session, by tool name.
    allowed_tools: list[str] = Field(default_factory=list[str])
    pinned: bool = False
    archived_at: datetime | None = None
    # How full the agent's context window was after its last turn (D032).
    context: ContextUsage | None = None
    # The pull request's last known status on GitHub, and a short summary of it (D034).
    pr: PrStatus | None = None
    pr_summary: str | None = None
    # The pull request's review comments and which of them went to the agent (B101).
    review: PrReview | None = None
    # Merge the pull request once its checks pass, as the user asked (B149).
    merge_when_ready: MergeWhenReady | None = None
    # The chat whose branch this one's starts from, and a rebase waiting (B149).
    stack: Stack | None = None
    # The review guide written for the pull request (B149).
    pr_guide: PrGuide | None = None
    # Why the session looks stuck right now, if it does (D036).
    stuck: StuckFlag | None = None
    # Set while the chat is paused at the usage limit (B78).
    limit_pause: LimitPause | None = None
    # The Autopilot run in progress, and the last one's report until it is dismissed.
    autopilot: Autopilot | None = None
    # The computer-use targets the user let the chat use (B150).
    computer_targets: list[str] = Field(default_factory=list[str])
    # A rewound or forked conversation its next run cuts into a new engine session: resume
    # `fork_from` up to the entry `fork_at`, refusing unless only the turn of `fork_drops`
    # goes when that is set (B59). Cleared once the run reports the new session.
    fork_from: str | None = Field(default=None, exclude=True)
    fork_at: str | None = Field(default=None, exclude=True)
    fork_drops: str | None = Field(default=None, exclude=True)
    # The worktrees the chat left, oldest first; where it works now is `mode`, `cwd`,
    # `worktree_path` and `branch` (B119).
    earlier_worktrees: list[EarlierWorktree] = Field(default_factory=list[EarlierWorktree])
    # When the chat last moved to another folder; None until it does (B119).
    moved_at: datetime | None = None
    # Changes waiting for the turn's end, and what the agent hears next about one that
    # failed (B119).
    pending_worktree: PendingWorktree | None = Field(default=None, exclude=True)
    worktree_note: str | None = Field(default=None, exclude=True)

    @field_validator("stuck", mode="before")
    @classmethod
    def _without_long_turn(cls, value: object) -> object:
        """A long-turn flag from before B177.1, a reason that is gone, is no flag."""
        stored: object = value
        if isinstance(stored, dict) and cast("dict[str, object]", stored).get("reason") == (
            "long_turn"
        ):
            return None
        return value


type Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class CreateSession(BaseModel):
    model_config = ConfigDict(extra="forbid")

    repo: str
    # May be left out for a chat from an issue, whose first message is the issue (B101).
    prompt: Annotated[str, StringConstraints(strip_whitespace=True)] = ""
    # The number of an open GitHub issue of the repo that the chat starts from (B101).
    issue: Annotated[int, Field(gt=0)] | None = None
    # Defaults to a short title derived from the prompt.
    title: Annotated[Text, StringConstraints(max_length=200)] | None = None
    # Defaults to the repo's `worktree.default` when set, else `[agents] default_mode`.
    mode: SessionMode | None = None
    # Defaults come from the `agents` settings when the chat is on their engine, else the
    # engine's default model, Medium (or the closest level) and Ask (B94).
    model: ModelChoice = None
    effort: Effort | None = None
    permission_mode: PermissionMode | None = None
    # The engine the chat runs on, such as "claude" or "codex" (B91); null is the agent
    # defaults' engine (B94).
    provider: Text | None = None
    attachment_ids: list[str] = Field(default_factory=list[str])
    # Only for a worktree chat (B55): its new branch's name instead of a generated one, and
    # the local branch it starts from instead of the default branch.
    branch: str | None = None
    base: str | None = None
    # An existing linked worktree of the repo to work in instead of a new one (B96): the
    # chat takes its branch and shares it with the worktree's other chats.
    worktree_path: Path | None = None
    # An existing local branch to work on itself (B96): in place when the project folder
    # is on it, in the linked worktree that has it checked out, else in a new worktree of
    # Nest's with it checked out.
    on_branch: str | None = None
    # Starts the chat on Autopilot, in a worktree unless `mode` says otherwise.
    autopilot: SetAutopilot | None = None
    # In the engine's sandbox; null follows the `[agents] sandbox` setting (B177.2).
    sandbox: bool | None = None

    @model_validator(mode="after")
    def _prompt_or_issue(self) -> "CreateSession":
        if not self.prompt and self.issue is None:
            msg = "a prompt is required unless the chat starts from an issue"
            raise ValueError(msg)
        return self


class SendMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: Text
    attachment_ids: list[str] = Field(default_factory=list[str])
    # While a turn runs: stop it and start this message right after, ahead of the queue
    # (a nudge to a stuck agent, D036). Ignored when the session is idle.
    interrupt: bool = False


# What a rewind restores to before a user message, as in Claude Code: the files the agent
# changed (IMP-02), the conversation (B59), or both.
type Restore = Literal["code", "conversation", "both"]


class RewindRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # The id of the `session.user_message` event to restore to before (IMP-02).
    message: int = Field(ge=1)
    restore: Restore = "code"
    # True once the user confirmed restoring shared files another chat or the user edited (B177.3).
    confirm_shared: bool = False


class ForkRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # The id of the `session.user_message` event the new chat's conversation stops before.
    message: int = Field(ge=1)


class AttachmentSummary(BaseModel):
    id: str
    filename: str
    media_type: str
    size: int


class RewindReply(RewindResult):
    """A rewind previewed or done (B59). The file fields are the files' part; with only
    the conversation restored they stay empty, `can_rewind` true.
    """

    restore: Restore = "code"
    # The rewound message, for the composer when the conversation is restored ("edit").
    text: str | None = None
    attachments: list[AttachmentSummary] = Field(default_factory=list[AttachmentSummary])
    # Shared files restoring code would overwrite, naming the other chat(s) or You (B177.3).
    shared_files: list[SharedRewindFile] = Field(default_factory=list[SharedRewindFile])


class QueuedMessage(BaseModel):
    """A message sent while a turn ran, waiting until the agent reads it (D032, B59)."""

    id: str
    text: str
    attachments: list[AttachmentSummary]
    created_at: datetime
    # Written into the running turn: the agent reads it at its next step, or starts its
    # next turn with it. Otherwise it waits for the turn to end (B59).
    sent: bool = False
    # Kept for the message's event when it starts; not part of the queue's payload (B41).
    from_pixie: str | None = Field(default=None, exclude=True)
    origin: MessageOrigin | None = Field(default=None, exclude=True)
    extra: dict[str, JsonValue] | None = Field(default=None, exclude=True)

    @property
    def sender(self) -> Sender:
        return Sender(self.from_pixie, self.origin, self.extra)


class ForkReply(BaseModel):
    """A new chat forked from a message (B59), and that message for its composer."""

    session: Session
    text: str
    attachments: list[AttachmentSummary]


class SendResult(Session):
    """The session a message went to; `queued_message` is set when it waits for the turn."""

    queued_message: QueuedMessage | None = None


class UpdateSession(BaseModel):
    """Fields left out (or null) are unchanged."""

    model_config = ConfigDict(extra="forbid")

    model: str | None = None
    permission_mode: PermissionMode | None = None
    # Applies when the agent run next opens: the next message reopens an idle run (I-006).
    effort: Effort | None = None
    # Applies when the agent run next opens, as the effort does; "auto" is the engine's own
    # (B146).
    compact_at: CompactAt | Literal["auto"] | None = None
    # Applies when the agent run next opens, as the effort does (B177.2).
    sandbox: bool | None = None
    title: Annotated[Text, StringConstraints(max_length=120)] | None = None
    pinned: bool | None = None
    # True archives the session and closes its agent run; false restores it.
    archived: bool | None = None


@dataclass(frozen=True)
class ChatImport:
    """A Claude Code or Codex chat to continue as a Nest session (D028, B113)."""

    repo: str
    title: str
    prompt: str
    cwd: Path
    provider_session_id: str
    # Its messages as session events (type and payload), oldest first.
    history: list[tuple[str, dict[str, JsonValue]]]
    # The engine it continues on.
    provider: str = "claude"
    # The model it last ran on, kept when the engine lists it.
    model: str | None = None
