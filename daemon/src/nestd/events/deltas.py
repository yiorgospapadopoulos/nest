"""Streaming text deltas, merged where that changes nothing a client shows (B177.8.2).

A delta merges into the one before it only when that is the same chat's last event and
carries the same kind of text for the same agent, so every client still sees each chat's
events in the order they happened, just in fewer, longer pieces.
"""

from collections.abc import Iterable

from nestd.events import types
from nestd.events.models import Event

DELTA_TYPES: frozenset[str] = frozenset(
    {
        types.SESSION_DELTA,
        types.SESSION_THINKING_DELTA,
        types.SESSION_SUBAGENT_DELTA,
        types.SIDE_CHAT_DELTA,
    }
)

type _Key = tuple[str, str | None, str | None]


def is_delta(event: Event) -> bool:
    return (
        event.id is None
        and event.type in DELTA_TYPES
        and isinstance(event.payload.get("text"), str)
    )


def _key(event: Event) -> _Key:
    parent = event.payload.get("parent_tool_use_id")
    return (event.type, event.session_id, parent if isinstance(parent, str) else None)


def _joined(first: Event, parts: list[str]) -> Event:
    return Event.trusted(
        id=None,
        type=first.type,
        ts=first.ts,
        session_id=first.session_id,
        payload={**first.payload, "text": "".join(parts)},
    )


def merged(events: Iterable[Event]) -> list[Event]:
    """`events` with each run of one chat's deltas of one kind joined into one."""
    kept: list[Event] = []
    # Each kept delta's key and its run's texts, joined once at the end; None for the rest.
    runs: list[tuple[_Key, list[str]] | None] = []
    # The index in `kept` of each chat's last event.
    last_of: dict[str | None, int] = {}
    for event in events:
        delta = is_delta(event)
        at = last_of.get(event.session_id)
        run = None if at is None or not delta else runs[at]
        # A delta that replaces the text so far (a catch-up) starts a run of its own.
        if run is not None and run[0] == _key(event) and event.payload.get("replace") is not True:
            run[1].append(str(event.payload["text"]))
            continue
        last_of[event.session_id] = len(kept)
        kept.append(event)
        runs.append((_key(event), [str(event.payload["text"])]) if delta else None)
    return [
        event if run is None or len(run[1]) == 1 else _joined(event, run[1])
        for event, run in zip(kept, runs, strict=True)
    ]
