"""Keeps the computer awake while any chat's turn runs, unless the user turned it off in
Settings (`[limits] keep_awake`, B177.1). A chat waiting on the user does not hold it.
"""

from collections.abc import Callable

from nestd.platform.keep_awake import KeepAwake
from nestd.sessions.models import Session, SessionState

HOLDER = "chats"
_WORKING = frozenset({SessionState.STARTING, SessionState.RUNNING})


class AwakeWhileWorking:
    """A state follower: it sees every session's state change."""

    def __init__(self, keep_awake: KeepAwake, enabled: Callable[[], bool]) -> None:
        self._keep_awake = keep_awake
        self._enabled = enabled
        self._working: set[str] = set()
        self._holding = False

    @property
    def holding(self) -> bool:
        """Whether working chats hold the computer awake now."""
        return self._holding

    async def state_changed(self, session: Session) -> None:
        if session.state in _WORKING:
            self._working.add(session.id)
        else:
            self._working.discard(session.id)
        await self.apply()

    async def purged(self, session_id: str) -> None:
        self._working.discard(session_id)
        await self.apply()

    async def apply(self) -> None:
        """Hold or let go as the chats and the setting are now; called again when the
        setting changes.
        """
        hold = bool(self._working) and self._enabled()
        if hold == self._holding:
            return
        self._holding = hold
        if hold:
            await self._keep_awake.hold(HOLDER)
        else:
            await self._keep_awake.release(HOLDER)
