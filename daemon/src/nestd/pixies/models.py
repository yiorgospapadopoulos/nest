"""Pixies and their files, as the API and the store see them (D072)."""

from datetime import datetime
from typing import Annotated, Literal, cast

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from nestd.config.models import (
    Autonomy,
    Color,
    CompactAt,
    Effort,
    Mascot,
    MaxPerDay,
    MaxRunning,
    PermissionMode,
    PixieDefaults,
    ProjectAccess,
)

NAME_MAX = 40
# The engine a pixie runs on unless set otherwise (B91).
DEFAULT_PROVIDER = "claude"
type Name = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=NAME_MAX)
]


# Keys of pixie requests from clients before B85 (D109): ignored, not refused.
_REMOVED = (
    "projects",
    "all_projects",
    "background",
    "report_push",
    "allowed_tools",
    "disallowed_tools",
)


class _IgnoresRemoved(BaseModel):
    model_config = ConfigDict(extra="forbid")

    @model_validator(mode="before")
    @classmethod
    def _ignore_removed(cls, data: object) -> object:
        if not isinstance(data, dict):
            return data
        items = cast("dict[str, object]", data).items()
        return {key: value for key, value in items if key not in _REMOVED}


class PixieSettings(_IgnoresRemoved):
    """Everything the user sets on a pixie."""

    name: Name
    mascot: Mascot = "bluebell"
    color: Color = "#8B7CF6"
    # The engine it runs on, such as "claude" or "codex" (B91).
    provider: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)] = (
        DEFAULT_PROVIDER
    )
    # None: the engine's default model (on Claude, the agent defaults' model) and effort.
    model: str | None = None
    effort: Effort | None = None
    # Where its chats, habit runs and calls compact by themselves; None: the engine's own
    # (B146).
    compact_at: CompactAt | None = None
    # Its chats, habit runs and calls on another engine run in the engine's sandbox (a call
    # on the caller's engine is a subagent, in the caller's); None: as the `[agents] sandbox`
    # setting says for chats working alone (B177.2).
    sandbox: bool | None = None
    permission_mode: PermissionMode = "default"
    autonomy: Autonomy = "observe"
    project_access: ProjectAccess = "edit"
    # Claude Code skill names; empty means every skill.
    skills: list[str] = Field(default_factory=list[str])
    can_call: list[str] = Field(default_factory=list[str])
    hidden: bool = False
    max_running: MaxRunning = 2
    max_per_day: MaxPerDay = 5


class CreatePixie(PixieSettings):
    # Derived from the name when left out.
    slug: str | None = None
    # The first SOUL.md; a short default when empty.
    soul: Annotated[str, StringConstraints(max_length=20_000)] = ""

    def with_defaults(self, defaults: PixieDefaults) -> "CreatePixie":
        """The fields the client left out taken from `[pixies]` (D104). Its model is a
        Claude model, so a pixie on another engine starts with that engine's default (B91).
        """
        wanted = {
            name: getattr(defaults, name)
            for name in _FROM_DEFAULTS
            if name not in self.model_fields_set
            and (name != "model" or self.provider == DEFAULT_PROVIDER)
        }
        return self.model_copy(update=wanted)


# The `[pixies]` keys a new pixie starts with.
_FROM_DEFAULTS = ("model", "autonomy", "project_access", "max_running", "max_per_day")


class UpdatePixie(_IgnoresRemoved):
    """Fields left out (or null) are unchanged, except that an explicit null `model` or
    `effort` sets it back to the default and an explicit null `team_id` leaves the team.
    """

    model_config = ConfigDict(extra="forbid")

    name: Name | None = None
    slug: str | None = None
    mascot: Mascot | None = None
    color: Color | None = None
    # Another engine starts the pixie's next chat afresh, and its model and effort go back
    # to that engine's defaults unless given with it.
    provider: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)] | None = None
    model: str | None = None
    effort: Effort | None = None
    # "auto" is the engine's own (B146).
    compact_at: CompactAt | Literal["auto"] | None = None
    # "default" follows the setting again (B177.2).
    sandbox: bool | Literal["default"] | None = None
    permission_mode: PermissionMode | None = None
    autonomy: Autonomy | None = None
    project_access: ProjectAccess | None = None
    skills: list[str] | None = None
    can_call: list[str] | None = None
    hidden: bool | None = None
    max_running: MaxRunning | None = None
    max_per_day: MaxPerDay | None = None
    # A team's id to join it (B40).
    team_id: str | None = None


class PixieOrder(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Every pixie's id, each once, in the new order.
    ids: list[str]


class Pixie(PixieSettings):
    id: str
    slug: str
    position: int
    # Its team, if any (B40).
    team_id: str | None = None
    chat_session_id: str | None
    created_at: datetime
    updated_at: datetime
    # Its `action` reports the user has not read (B42); counted, not stored.
    unread_action_reports: int = 0


class CreateTeam(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Name
    # Derived from the name when left out; one namespace with pixie slugs.
    handle: str | None = None


class UpdateTeam(BaseModel):
    """Fields left out (or null) are unchanged."""

    model_config = ConfigDict(extra="forbid")

    name: Name | None = None
    handle: str | None = None
    # Must be one of the team's members.
    leader_id: str | None = None


class PixieTeam(BaseModel):
    """Pixies that are called together with `@handle` (B40). Its members are the pixies
    whose `team_id` is its id; the leader is one of them, None only without members.
    """

    id: str
    name: str
    handle: str
    leader_id: str | None
    position: int
    created_at: datetime
    updated_at: datetime


class FileText(BaseModel):
    """A pixie file's text and the hash a later write must name."""

    text: str
    hash: str


class WriteFile(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: Annotated[str, StringConstraints(max_length=200_000)]
    # The hash the writer read; None only for a note that does not exist yet.
    hash: str | None


class SearchHit(BaseModel):
    # "MEMORY.md", "notes/<name>.md" or "archive/<YYYY-MM>.md".
    file: str
    line: str


class PixieActivity(BaseModel):
    """One thing a pixie did through its Nest tools (B41)."""

    id: int
    ts: datetime
    tool: str
    # The chat it acted on, if any.
    session_id: str | None
    summary: str


def run_model(pixie: Pixie, default_model: str | None) -> str | None:
    """The model a run of the pixie asks for: its own, else on Claude the agent defaults'
    (`default_model`), else its engine's default (B91).
    """
    if pixie.model is not None or pixie.provider != DEFAULT_PROVIDER:
        return pixie.model
    return default_model
