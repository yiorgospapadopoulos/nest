"""Chats cut off by a restart, a crash or an update carry on by themselves (B177.1).

When the daemon stops, it marks each chat whose turn it cuts off with `cut_off_at` on the
interrupted state; a hard kill leaves the chat in flight, and the next start marks it the
same way. At the start after, a marked chat cut off within MAX_AGE:

- that was waiting on the user (a permission, a question or a plan) shows its card again,
  and the answer starts the chat again, told what was answered;
- otherwise goes on with a short note, unless it was cut off right after carrying on
  MAX_TRIES times in a row: then it waits for the user, with the reason in the chat.

Chats on Autopilot (which goes on by itself), paused at the usage limit, archived, or a
pixie called from another chat (whose caller hears that it stopped) are left as they are.
"""

import logging
from collections.abc import Awaitable, Callable
from contextlib import suppress
from datetime import datetime, timedelta

from pydantic import JsonValue

from nestd.approvals.models import BLOCKING, Approval, ApprovalKind
from nestd.approvals.queue import ApprovalQueue
from nestd.clock import Clock
from nestd.config.models import PermissionMode
from nestd.errors import NestError
from nestd.events import types
from nestd.events.bus import EventBus
from nestd.sessions.errors import SessionNotFoundError
from nestd.sessions.models import IN_FLIGHT, Sender, Session, SessionState
from nestd.sessions.prompts import PLAN_APPROVED_MODE, PLAN_MODES
from nestd.sessions.states import StateWriter
from nestd.sessions.store import SessionStore

logger = logging.getLogger(__name__)

# In the interrupted state's event: when the daemon cut the turn off.
CUT_OFF_AT = "cut_off_at"
# In a card shown again after a restart: nothing waits on it, its answer starts the chat.
RESTORED = "restored"
RESTART_RESUME = Sender(origin="restart_resume")
MAX_AGE = timedelta(hours=24)
MAX_TRIES = 3
NOTICE_KIND = "carry_on"

RESUME_TEXT = (
    "Nest restarted and cut off your turn. Pixie calls and helpers that were running "
    "stopped with it. Check where you were, and keep going."
)
GAVE_UP_TEXT = (
    "Cut off {tries} times in a row right after carrying on by itself, so this chat waits "
    "for you. Send a message to go on."
)
FAILED_TEXT = "Could not carry on by itself after Nest restarted: {error}"
_WAITED = "Nest restarted while you waited for {what}."

type Send = Callable[[str, str, Sender], Awaitable[object]]
type SetMode = Callable[[str, PermissionMode], Awaitable[object]]


class CarryOn:
    def __init__(
        self,
        store: SessionStore,
        bus: EventBus,
        approvals: ApprovalQueue,
        states: StateWriter,
        clock: Clock,
        send: Send,
        set_mode: SetMode,
    ) -> None:
        self._store = store
        self._bus = bus
        self._approvals = approvals
        self._states = states
        self._clock = clock
        self._send = send
        self._set_mode = set_mode
        # The chats this start resumed or showed waiting again.
        self._carried: set[str] = set()
        # Whoever answers, the user or a pixie.
        approvals.on_resolved(self.answered)

    def carried_on(self, session_id: str) -> bool:
        """Whether this start resumed the chat, or showed what it waited on again."""
        return session_id in self._carried

    async def start(self) -> None:
        """On start, after the sessions recovered: every permission, question or plan
        waits on nothing now, so each is shown again or expires, and the chats go on.
        """
        waiting: list[tuple[str, list[Approval]]] = []
        going_on: list[str] = []
        for session_id, cut_off in (await self._marked()).items():
            try:
                session = await self._store.get(session_id)
            except SessionNotFoundError:
                continue
            if not self._carries_on(session, cut_off):
                continue
            cards = [
                card
                for card in await self._approvals.blocking(session_id)
                # A called pixie's card goes with its call, which its caller hears stopped.
                if "call" not in card.payload
            ]
            if cards:
                waiting.append((session_id, cards))
            else:
                going_on.append(session_id)
        await self._approvals.expire_stale(keep={card.id for _, cards in waiting for card in cards})
        for session_id, cards in waiting:
            # One chat must never keep the daemon from starting, here and below.
            try:
                for card in cards:
                    await self._approvals.update(card.id, {**card.payload, RESTORED: True})
                await self._states.set(session_id, SessionState.WAITING)
                self._carried.add(session_id)
            except Exception:
                logger.exception("session %s did not show what it waits on again", session_id)
        for session_id in going_on:
            try:
                if await self._go_on(session_id):
                    self._carried.add(session_id)
            except Exception:
                logger.exception("session %s did not carry on", session_id)

    async def answered(self, approval: Approval) -> None:
        """A card shown again after a restart was answered: the chat starts again with
        what the user chose, as the engine would have heard it.
        """
        if approval.payload.get(RESTORED) is not True:
            return
        resolution = approval.resolution or {}
        if approval.kind is ApprovalKind.PERMISSION and resolution.get("behavior") == "allow":
            self._approvals.grant(approval)
        # One answer starts the chat; any other card the restart left is asked again.
        await self._approvals.expire(
            approval.session_id, BLOCKING, "the chat went on after another answer"
        )
        if approval.kind is ApprovalKind.PLAN and resolution.get("decision") == "approve":
            chosen = resolution.get("mode")
            mode = PLAN_MODES.get(chosen if isinstance(chosen, str) else "", PLAN_APPROVED_MODE)
            try:
                await self._set_mode(approval.session_id, mode)
            except NestError as error:
                logger.warning("the approved plan's mode was not set (%s)", error)
        await self._send_or_note(approval.session_id, answer_text(approval))

    async def state_changed(self, session: Session) -> None:
        """What the user allowed on a card shown again lasts for the turn its answer starts:
        once the chat rests, the agent asks again.
        """
        if session.state not in IN_FLIGHT:
            self._approvals.drop_grants(session.id)

    async def purged(self, session_id: str) -> None:
        self._approvals.drop_grants(session_id)

    async def _marked(self) -> dict[str, datetime]:
        """The chats whose latest state is the interrupted one a restart left."""
        marked: dict[str, datetime] = {}
        for event in await self._bus.latest_of_each_session(types.SESSION_STATE):
            at = event.payload.get(CUT_OFF_AT)
            state = event.payload.get("state")
            if event.session_id is None or state != SessionState.INTERRUPTED:
                continue
            if isinstance(at, str):
                with suppress(ValueError):
                    marked[event.session_id] = datetime.fromisoformat(at)
        return marked

    def _carries_on(self, session: Session, cut_off: datetime) -> bool:
        return (
            session.state is SessionState.INTERRUPTED
            and session.archived_at is None
            and session.autopilot is None
            and session.limit_pause is None
            and session.called_by is None
            and self._clock.now() - cut_off <= MAX_AGE
        )

    async def _go_on(self, session_id: str) -> bool:
        tries = await self._store.restart_resumes(session_id)
        if tries >= MAX_TRIES:
            await self._give_up(session_id, GAVE_UP_TEXT.format(tries=tries))
            return False
        return await self._send_or_note(session_id, RESUME_TEXT)

    async def _send_or_note(self, session_id: str, text: str) -> bool:
        """Whether the message went; if not, the chat says why and waits."""
        try:
            await self._send(session_id, text, RESTART_RESUME)
        except NestError as error:
            logger.warning("session %s did not carry on (%s)", session_id, error)
            await self._give_up(session_id, FAILED_TEXT.format(error=error))
            return False
        return True

    async def _give_up(self, session_id: str, text: str) -> None:
        """The reason in the chat, and a state without the mark, so the next start does
        not try again.
        """
        self._approvals.drop_grants(session_id)
        await self._bus.publish(
            types.SESSION_NOTICE, {"kind": NOTICE_KIND, "text": text}, session_id
        )
        await self._states.set(session_id, SessionState.INTERRUPTED)


def answer_text(approval: Approval) -> str:
    """What the agent is told the user answered to a card from before the restart."""
    resolution = approval.resolution or {}
    message = _str(resolution.get("message"))
    if approval.kind is ApprovalKind.PERMISSION:
        tool = _str(approval.payload.get("tool")) or "a tool"
        waited = _WAITED.format(what=f"permission to use {tool}")
        if resolution.get("behavior") == "allow":
            return f"{waited} The user allowed it, so try it again."
        return f"{waited} The user denied it{_said(message)}. Do not try it again."
    if approval.kind is ApprovalKind.QUESTION:
        waited = _WAITED.format(what="the user's answer")
        answers = resolution.get("answers")
        if isinstance(answers, dict):
            lines = "\n".join(f"{question}: {answer}" for question, answer in answers.items())
            return f"{waited} They answered:\n{lines}"
        return f"{waited} The user dismissed your question{_said(message)}."
    waited = _WAITED.format(what="the user to review your plan")
    if resolution.get("decision") == "approve":
        return f"{waited} The user approved it, so go ahead."
    return f"{waited} The user wants you to keep planning{_said(message)}."


def _said(message: str | None) -> str:
    return f', saying: "{message}"' if message else ""


def _str(value: JsonValue) -> str | None:
    return value.strip() or None if isinstance(value, str) else None
