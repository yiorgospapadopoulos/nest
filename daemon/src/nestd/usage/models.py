from dataclasses import dataclass
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, computed_field

from nestd.providers.base import TokenUsage, window_label

type PeriodUnit = Literal["day", "week", "month", "year"]


@dataclass(frozen=True)
class Turn:
    """One recorded row: a main-chat turn, or a subagent's API reply."""

    at: datetime
    session_id: str
    repo: str
    subagent: bool
    tokens: TokenUsage
    # The engine the chat ran on (B91), or `LOCAL`.
    provider: str = "claude"
    # None for a row from before models were kept, or an engine that does not say.
    model: str | None = None
    # The account it ran on (B98); None for an earlier row, or an engine without accounts.
    account_id: str | None = None


class TokenTotals(TokenUsage):
    # All four components together.
    total: int = 0


class BarPart(BaseModel):
    """One model's part of a bar."""

    provider: str
    model: str | None
    tokens: int


class BarUsage(BaseModel):
    # The local start of the bar's hour, day or month, with its UTC offset.
    start: datetime
    tokens: int
    sessions: int
    # In the order of the period's engines and their models; none without tokens.
    parts: list[BarPart] = Field(default_factory=list[BarPart])


class EngineShare(BaseModel):
    provider: str
    tokens: int


class ProjectUsage(BaseModel):
    name: str
    tokens: int
    # Every pixie chat together, under the name "Pixies".
    pixies: bool
    # In the order of the period's engines.
    engines: list[EngineShare] = Field(default_factory=list[EngineShare])


class PixieUsage(BaseModel):
    """The tokens of one pixie's own chats."""

    # None for every deleted pixie together.
    id: str | None
    name: str
    tokens: int


class ModelUsage(BaseModel):
    """One model's part of an engine's tokens (B177.8.9)."""

    # None for tokens whose model is not known: those from before Nest kept it.
    model: str | None
    # "Opus 5.5"; None without a model.
    label: str | None
    tokens: int


class EngineUsage(BaseModel):
    """One engine's part of a period's tokens (B91)."""

    # An engine's id, or `local` for every local model, whichever engine ran it.
    provider: str
    tokens: int
    sessions: int
    # Most tokens first, the unknown one last.
    models: list[ModelUsage] = Field(default_factory=list[ModelUsage])


class AccountUsage(BaseModel):
    """One account's part of a period's tokens (B177.8.9)."""

    provider: str
    # None for an engine's tokens whose account is not known.
    id: str | None
    tokens: int


class ProbeTotals(BaseModel):
    """The usage probes of a period: Nest overhead, not part of the other totals."""

    count: int = 0
    tokens: int = 0


class PeriodUsage(BaseModel):
    unit: PeriodUnit
    # The period's first and last local days.
    start: date
    end: date
    # Whether the period holds today.
    current: bool
    # Distinct chats with tokens recorded in the period.
    sessions: int
    # Chats and subagents together.
    tokens: TokenTotals
    # The subagents' part of `tokens`.
    subagents: TokenTotals
    # The user's own chats, without their subagents and without pixies' chats.
    chats: int = 0
    bars: list[BarUsage]
    # By project, most tokens first; none without tokens.
    projects: list[ProjectUsage]
    probes: ProbeTotals = Field(default_factory=ProbeTotals)
    # The Claude calls artifact pages made (B88), Nest overhead like the probes.
    asks: ProbeTotals = Field(default_factory=ProbeTotals)
    # By engine, Claude first, then by name, local models last; none without tokens (B91).
    engines: list[EngineUsage] = Field(default_factory=list[EngineUsage])
    # By engine and account, local models left out.
    accounts: list[AccountUsage] = Field(default_factory=list[AccountUsage])
    # By pixie, most tokens first; together they are the "Pixies" project.
    pixies: list[PixieUsage] = Field(default_factory=list[PixieUsage])


class LimitWindow(BaseModel):
    utilization: float
    resets_at: datetime | None
    # When the engine last reported this window.
    updated_at: datetime


class UsageLimits(BaseModel):
    five_hour: LimitWindow | None
    seven_day: LimitWindow | None


class EngineLimitWindow(LimitWindow):
    """One of another engine's windows, by its length (B91)."""

    # None when the engine left the length out.
    minutes: int | None

    @computed_field
    @property
    def label(self) -> str:
        """ "5 hour", "Weekly", "30 day": what clients call the window."""
        return window_label(self.minutes)


class EngineLimits(BaseModel):
    """Another engine's windows, whichever its plan has, shortest first (B91: Codex)."""

    windows: list[EngineLimitWindow]


class AccountWindow(BaseModel):
    """One of an account's windows as `GET /api/accounts` lists them (B98)."""

    # "5 hour", "Weekly", or a per-model one's "Fable weekly" (B161).
    label: str
    # The model a per-model window is for, as Claude Code names it ("Fable"); None for
    # the account's own windows. The usage chip leaves these out (B161).
    scope: str | None = None
    # Claude's five-hour window is 300, its weekly one 10080; None when not known.
    minutes: int | None
    utilization: float
    resets_at: datetime | None
    updated_at: datetime
    # Its reset time passed since the last report: it reads as 0 until the next one.
    reset: bool


CLAUDE = "claude"
# What local models' turns are counted under, whichever engine ran them.
LOCAL = "local"
# The engines whose usage windows Nest keeps (B91).
type UsageProvider = Literal["claude", "codex", "antigravity"]
