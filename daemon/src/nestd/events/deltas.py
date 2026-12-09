"""Streaming text deltas, merged where that changes nothing a client shows (B177.8.2).

A delta merges into the one before it only when that is the same chat's last event and
carries the same kind of text for the same agent, so every client still sees each chat's
events in the order they happened, just in fewer, longer pieces.
"""

from collections.abc import Iterable

from nestd.events import types
from nestd.events.models import Event

DELTA_TYPES: frozenset[str] = frozenset(
    {types.SESSION_DELTA, types.SESSION_THINKING_DELTA, types.SESSION_SUBAGENT_DELTA}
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


def _joined(first: Event, second: Event) -> Event:
    text = f"{first.payload['text']}{second.payload['text']}"
    return Event(
        id=None,
        type=first.type,
        ts=first.ts,
        session_id=first.session_id,
        payload={**first.payload, "text": text},
    )


def merged(events: Iterable[Event]) -> list[Event]:
    """`events` with each run of one chat's deltas of one kind joined into one."""
    kept: list[Event] = []
    # The index in `kept` of each chat's last event.
    last_of: dict[str | None, int] = {}
    for event in events:
        at = last_of.get(event.session_id)
        # A delta that replaces the text so far (a catch-up) starts a run of its own.
        if (
            at is not None
            and is_delta(event)
            and is_delta(kept[at])
            and _key(kept[at]) == _key(event)
            and event.payload.get("replace") is not True
        ):
            kept[at] = _joined(kept[at], event)
            continue
        last_of[event.session_id] = len(kept)
        kept.append(event)
    return kept
