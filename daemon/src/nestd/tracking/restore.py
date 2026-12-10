"""Builds a session's tracker the first time it is needed, as after a restart (B177.8.14).

A long chat has tens of thousands of events, and its latest `session.tasks` and
`session.agents` already hold nearly all a replay would find, so a tracker starts from
those and applies only what came after. All is replayed where they cannot be trusted: with
none stored, after a rewind (which drops events from under them), and while a subagent or
background command still ran, as a snapshot leaves out how it was started.
"""

from datetime import datetime

from pydantic import JsonValue, TypeAdapter, ValidationError

from nestd.events import types
from nestd.events.bus import EventBus, Newest
from nestd.providers.base import AgentTask
from nestd.tracking.models import BackgroundSummary, TrackedAgent, TrackedTask
from nestd.tracking.tracker import TRACKED, SessionTracker

_AGENTS = TypeAdapter(list[TrackedAgent])
_TASKS = TypeAdapter(list[TrackedTask])
_SNAPSHOTS = (types.SESSION_TASKS, types.SESSION_AGENTS, types.SESSION_REWOUND)
# What a restored tracker needs from before its snapshots: the folder, and the tasks that
# later updates refer to.
_BEFORE = (types.SESSION_CREATED, types.SESSION_WORKSPACE, types.SESSION_AGENT_TASK)
# How many messages are read at a time, newest first, to find the agent's latest text.
_PAGE = 20


async def load_tracker(bus: EventBus, session_id: str) -> SessionTracker:
    newest = {event.type: event for event in await bus.newest_of([session_id], _SNAPSHOTS)}
    tasks = newest.get(types.SESSION_TASKS)
    listed = [] if tasks is None else tasks_in(tasks.payload)
    tracker = await _restored(bus, session_id, newest)
    if tracker is None or tracker.tasks.missed:
        tracker = await replayed(bus, session_id)
    tracker.tasks_unpublished = tracker.tasks.snapshot() != listed
    return tracker


async def replayed(bus: EventBus, session_id: str) -> SessionTracker:
    """A tracker built from every event."""
    tracker = SessionTracker()
    for event in await bus.session_events(session_id, types=TRACKED):
        tracker.apply(event)
    return tracker


def tasks_in(payload: dict[str, JsonValue]) -> list[TrackedTask] | None:
    """A published task list; None when another version wrote it differently."""
    try:
        return _TASKS.validate_python(payload.get("tasks"))
    except ValidationError:
        return None


async def _restored(
    bus: EventBus, session_id: str, newest: dict[str, Newest]
) -> SessionTracker | None:
    """A tracker from the newest snapshots and what followed; None when they cannot be
    trusted."""
    agents = newest.get(types.SESSION_AGENTS)
    tasks = newest.get(types.SESSION_TASKS)
    rewound = newest.get(types.SESSION_REWOUND)
    if agents is None:
        return None
    if rewound is not None and rewound.id > min(s.id for s in (agents, tasks) if s):
        return None
    listed = [] if tasks is None else tasks_in(tasks.payload)
    try:
        background = BackgroundSummary.model_validate(agents.payload.get("background"))
        board = _AGENTS.validate_python(agents.payload.get("agents"))
    except ValidationError:
        return None
    if listed is None or background.running:
        return None
    tracker = SessionTracker()
    tracker.restored = True
    tracker.tasks.restore(listed)
    tracker.tasks_through = 0 if tasks is None else tasks.id
    updates: list[tuple[AgentTask, datetime]] = []
    for event in await bus.session_events(session_id, 0, agents.id, types=_BEFORE):
        if event.type == types.SESSION_AGENT_TASK:
            updates.append((AgentTask.model_validate(event.payload), event.ts))
        else:
            tracker.apply(event)
    tracker.agents.restore(board, background.items, updates)
    # A message may have cleared the list, or a plan replaced it, before the agents' snapshot.
    for event in await bus.session_events(
        session_id,
        tracker.tasks_through,
        agents.id,
        types=(types.SESSION_USER_MESSAGE, types.SESSION_PLAN),
    ):
        if event.payload.get("parent_tool_use_id") is None:
            tracker.apply(event)
    for event in await bus.session_events(session_id, agents.id, types=TRACKED):
        tracker.apply(event)
    tracker.last_event_id = max(tracker.last_event_id, agents.id)
    if tracker.summary is None:
        tracker.summary = await _latest_text(bus, session_id, agents.id)
    return tracker


async def _latest_text(bus: EventBus, session_id: str, before_id: int) -> str | None:
    """The main agent's latest text before an event."""
    while True:
        page = await bus.session_events(session_id, 0, before_id, _PAGE, (types.SESSION_MESSAGE,))
        reader = SessionTracker()
        for event in page:
            reader.apply(event)
        if reader.summary is not None or len(page) < _PAGE or page[0].id is None:
            return reader.summary
        before_id = page[0].id
