"""The engine's suggested next message of a chat (B179): kept only in the live session
and announced by an ephemeral event, never part of the transcript.
"""

from nestd.events import types
from nestd.events.bus import EventBus
from nestd.sessions.live import LiveSession

# The longest suggestion kept; an engine's are one short line.
MAX_CHARS = 2000


async def offer(bus: EventBus, live: LiveSession, text: str) -> None:
    """Keeps and announces a suggestion that came while no turn runs; one that comes
    late, once the next turn started, is dropped.
    """
    text = text.strip()[:MAX_CHARS]
    if not text or live.turn_active or live.stopped or text == live.suggestion:
        return
    live.suggestion = text
    await bus.publish_ephemeral(types.SESSION_SUGGESTION, {"text": text}, live.session_id)


async def withdraw(bus: EventBus, live: LiveSession) -> None:
    """The suggestion goes, as a turn starts or the chat is rewound."""
    if live.suggestion is None:
        return
    live.suggestion = None
    await bus.publish_ephemeral(types.SESSION_SUGGESTION, {"text": None}, live.session_id)
