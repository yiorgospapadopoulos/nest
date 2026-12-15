"""Token totals of a day, week, month or year, with a bar per hour, day or month."""

import calendar
from bisect import bisect_right
from collections import Counter, defaultdict
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from nestd.providers.base import TokenUsage
from nestd.sessions.models import PIXIE_REPO_PREFIX
from nestd.usage.models import (
    CLAUDE,
    LOCAL,
    AccountUsage,
    BarPart,
    BarUsage,
    EngineShare,
    EngineUsage,
    ModelUsage,
    PeriodUnit,
    PeriodUsage,
    PixieUsage,
    ProbeTotals,
    ProjectUsage,
    TokenTotals,
    Turn,
)
from nestd.usage.naming import model_label

COMPONENTS = tuple(TokenUsage.model_fields)
PIXIES = "Pixies"
DELETED_PIXIES = "Deleted pixies"

type ModelKey = tuple[str, str | None]


@dataclass(frozen=True)
class Period:
    unit: PeriodUnit
    start: date
    end: date


def total(tokens: TokenUsage) -> int:
    return sum(getattr(tokens, name) for name in COMPONENTS)


def period_of(unit: PeriodUnit, day: date) -> Period:
    """The period of `unit` that holds `day`; weeks start on Monday."""
    match unit:
        case "day":
            return Period(unit, day, day)
        case "week":
            monday = day - timedelta(days=day.weekday())
            return Period(unit, monday, monday + timedelta(days=6))
        case "month":
            last = calendar.monthrange(day.year, day.month)[1]
            return Period(unit, day.replace(day=1), day.replace(day=last))
        case _:
            return Period(unit, date(day.year, 1, 1), date(day.year, 12, 31))


def bar_walls(period: Period) -> list[datetime]:
    """The local wall time each bar starts at, then the period's end."""
    following = period.end + timedelta(days=1)
    if period.unit == "day":
        hours = [datetime.combine(period.start, time(hour)) for hour in range(24)]
        return [*hours, datetime.combine(following, time())]
    if period.unit == "year":
        year = period.start.year
        return [datetime(year, month, 1) for month in range(1, 13)] + [datetime(year + 1, 1, 1)]
    days = (following - period.start).days
    return [datetime.combine(period.start + timedelta(days=n), time()) for n in range(days + 1)]


def summarize(
    period: Period,
    edges: list[datetime],
    turns: list[Turn],
    probes: list[int],
    asks: list[int],
    today: date,
    pixie_names: Mapping[str, str],
) -> PeriodUsage:
    """`edges` are the bars' aware starts and the period's end; rows outside are ignored.
    `pixie_names` are the pixies that still exist, by id.
    """
    turns = [turn for turn in turns if edges[0] <= turn.at < edges[-1]]
    engines = _engines(turns)
    bar_parts: list[Counter[ModelKey]] = [Counter() for _ in edges[1:]]
    bar_sessions: list[set[str]] = [set() for _ in bar_parts]
    accounts: Counter[tuple[str, str | None]] = Counter()
    projects: defaultdict[tuple[str, bool], Counter[str]] = defaultdict(Counter)
    pixie_tokens: Counter[str | None] = Counter()
    chats = 0
    for turn in turns:
        index = bisect_right(edges, turn.at) - 1
        used = total(turn.tokens)
        bar_parts[index][turn.provider, turn.model] += used
        bar_sessions[index].add(turn.session_id)
        if turn.provider != LOCAL:
            accounts[turn.provider, turn.account_id] += used
        pixies = turn.repo.startswith(PIXIE_REPO_PREFIX)
        projects[PIXIES if pixies else turn.repo, pixies][turn.provider] += used
        if pixies:
            pixie = turn.repo.removeprefix(PIXIE_REPO_PREFIX)
            pixie_tokens[pixie if pixie in pixie_names else None] += used
        elif not turn.subagent:
            chats += used
    return PeriodUsage(
        unit=period.unit,
        start=period.start,
        end=period.end,
        current=period.start <= today <= period.end,
        sessions=len({turn.session_id for turn in turns}),
        tokens=_totals(turns),
        subagents=_totals([turn for turn in turns if turn.subagent]),
        chats=chats,
        bars=[
            BarUsage(
                start=start,
                tokens=parts.total(),
                sessions=len(sessions),
                parts=[
                    BarPart(provider=engine.provider, model=model.model, tokens=tokens)
                    for engine in engines
                    for model in engine.models
                    if (tokens := parts[engine.provider, model.model])
                ],
            )
            for start, parts, sessions in zip(edges, bar_parts, bar_sessions, strict=False)
        ],
        projects=[
            ProjectUsage(
                name=name,
                tokens=used.total(),
                pixies=pixies,
                engines=[
                    EngineShare(provider=engine.provider, tokens=used[engine.provider])
                    for engine in engines
                    if used[engine.provider]
                ],
            )
            for (name, pixies), used in sorted(
                projects.items(), key=lambda kv: (-kv[1].total(), kv[0])
            )
            if used.total()
        ],
        probes=ProbeTotals(count=len(probes), tokens=sum(probes)),
        asks=ProbeTotals(count=len(asks), tokens=sum(asks)),
        engines=engines,
        accounts=[
            AccountUsage(provider=provider, id=account, tokens=used)
            for (provider, account), used in sorted(
                accounts.items(), key=lambda kv: (kv[0][0], kv[0][1] or "")
            )
            if used
        ],
        pixies=[
            PixieUsage(
                id=pixie,
                name=DELETED_PIXIES if pixie is None else pixie_names[pixie],
                tokens=tokens,
            )
            for pixie, tokens in pixie_tokens.most_common()
            if tokens
        ],
    )


def _engines(turns: list[Turn]) -> list[EngineUsage]:
    tokens: defaultdict[str, Counter[str | None]] = defaultdict(Counter)
    sessions: defaultdict[str, set[str]] = defaultdict(set)
    for turn in turns:
        tokens[turn.provider][turn.model] += total(turn.tokens)
        sessions[turn.provider].add(turn.session_id)
    return [
        EngineUsage(
            provider=name,
            tokens=models.total(),
            sessions=len(sessions[name]),
            models=_models(models),
        )
        for name, models in sorted(
            tokens.items(), key=lambda kv: (kv[0] != CLAUDE, kv[0] == LOCAL, kv[0])
        )
        if models.total()
    ]


def _models(tokens: Counter[str | None]) -> list[ModelUsage]:
    return [
        ModelUsage(model=model, label=None if model is None else model_label(model), tokens=count)
        for model, count in sorted(
            tokens.items(), key=lambda kv: (kv[0] is None, -kv[1], kv[0] or "")
        )
        if count
    ]


def _totals(turns: list[Turn]) -> TokenTotals:
    sums = {name: sum(getattr(turn.tokens, name) for turn in turns) for name in COMPONENTS}
    return TokenTotals(**sums, total=sum(sums.values()))
