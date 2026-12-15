"""The approval queue: items are stored, announced as events, and resolved through the API.

An agent run waiting on a permission or question holds a future that the resolution
completes. Reviews have no waiter; the review actions resolve them.
"""

import asyncio
from collections.abc import Awaitable, Callable, Collection, Sequence

from pydantic import JsonValue

from nestd.approvals.errors import ApprovalNotPendingError
from nestd.approvals.models import BLOCKING, Approval, ApprovalKind, ApprovalStatus
from nestd.approvals.store import ApprovalStore
from nestd.events import types
from nestd.events.bus import EventBus
from nestd.notifications.notifier import Notifier, NotifyKind

# Told whether the session still has a run waiting, after each change.
type WaitingCallback = Callable[[bool], Awaitable[None]]

_NOTICE: dict[ApprovalKind, NotifyKind] = {
    ApprovalKind.PERMISSION: "needs_approval",
    ApprovalKind.QUESTION: "question",
    # A plan blocks the agent like a question does.
    ApprovalKind.PLAN: "question",
    ApprovalKind.REVIEW: "review_ready",
    ApprovalKind.MERGE: "ready_to_merge",
    # Notified with the other approvals, under the clients' Approvals setting (B101).
    ApprovalKind.REVIEW_COMMENTS: "needs_approval",
    ApprovalKind.RESTACK: "needs_approval",
}


class ApprovalQueue:
    def __init__(self, store: ApprovalStore, bus: EventBus, notifier: Notifier) -> None:
        self._store = store
        self._bus = bus
        self._notifier = notifier
        # Approval id to (session id, the session whose run waits, future) for items an
        # agent run is waiting on. A called pixie's items are its caller's, as a subagent's
        # are, while its own run waits on them (B112).
        self._waiters: dict[str, tuple[str, str, asyncio.Future[Approval]]] = {}
        # Set while the daemon stops: what its runs wait on stays pending for the next
        # start, which shows it again or expires it (B177.1).
        self._keeping = False
        # Told of every item resolved, whoever answered it.
        self._on_resolved: list[Callable[[Approval], Awaitable[None]]] = []
        # Session id to the permissions the user allowed on a card a restart left, each
        # (tool, input, resolution): the agent's same request next is answered so (B177.1).
        self._grants: dict[str, list[tuple[str, JsonValue, dict[str, JsonValue]]]] = {}

    def on_resolved(self, callback: Callable[[Approval], Awaitable[None]]) -> None:
        self._on_resolved.append(callback)

    def grant(self, approval: Approval) -> None:
        """The permission the user allowed on `approval` is given to the agent's same
        request next, once.
        """
        tool = approval.payload.get("tool")
        if isinstance(tool, str) and approval.resolution is not None:
            self._grants.setdefault(approval.session_id, []).append(
                (tool, approval.payload.get("input"), approval.resolution)
            )

    def take_grant(
        self, session_id: str, tool: str, tool_input: JsonValue
    ) -> dict[str, JsonValue] | None:
        """The resolution granted for exactly this request, used up; None when none was."""
        grants = self._grants.get(session_id, [])
        for index, (granted_tool, granted_input, resolution) in enumerate(grants):
            if granted_tool == tool and granted_input == tool_input:
                del grants[index]
                return resolution
        return None

    def drop_grants(self, session_id: str) -> None:
        """The session's turn ended: what was allowed for it and not asked again is gone."""
        self._grants.pop(session_id, None)

    async def get(self, approval_id: str) -> Approval:
        return await self._store.get(approval_id)

    async def list_approvals(
        self, status: ApprovalStatus | None = None, repo: str | None = None
    ) -> list[Approval]:
        return await self._store.list_approvals(status, repo)

    async def pending(self, session_id: str, kind: ApprovalKind) -> Approval | None:
        items = await self._store.pending((kind,), session_id)
        return items[-1] if items else None

    async def pending_all(self, session_id: str, kind: ApprovalKind) -> list[Approval]:
        """Every pending item of the kind for the session, oldest first."""
        return await self._store.pending((kind,), session_id)

    async def blocking(self, session_id: str) -> list[Approval]:
        """The session's pending permissions, questions and plans, oldest first."""
        return await self._store.pending(BLOCKING, session_id)

    def keep_for_restart(self) -> None:
        """The daemon stops: what runs wait on is left pending, not expired (B177.1)."""
        self._keeping = True

    def waiting(self, session_id: str) -> bool:
        """Whether an agent run of the session, or of a pixie it called, waits on an item."""
        return any(session_id in (owner, run) for owner, run, _ in self._waiters.values())

    async def wait(
        self,
        session_id: str,
        kind: ApprovalKind,
        payload: dict[str, JsonValue],
        notice: str,
        on_waiting: WaitingCallback,
        run_session_id: str | None = None,
    ) -> Approval:
        """Create an item and wait until it is resolved or expired; return its final state.
        `run_session_id` is the session whose run waits, when not `session_id`'s own.
        """
        approval = await self._store.create(session_id, kind, payload)
        # Before anyone hears of the item: an answer that comes at once must find who waits.
        future = asyncio.get_running_loop().create_future()
        self._waiters[approval.id] = (session_id, run_session_id or session_id, future)
        try:
            await self._announce(approval, notice)
            await on_waiting(True)
            return await future
        finally:
            del self._waiters[approval.id]
            # A resolution that came just before the waiting task was cancelled still counts.
            if not self._keeping and not (future.done() and not future.cancelled()):
                await self._close(approval.id, ApprovalStatus.EXPIRED, {"reason": "cancelled"})
            await on_waiting(self.waiting(session_id))

    async def add(
        self,
        session_id: str,
        kind: ApprovalKind,
        payload: dict[str, JsonValue],
        notice: str,
        *,
        notify: bool = True,
    ) -> Approval:
        """Create an item nothing waits on, replacing the session's pending one of its kind;
        `notify` false creates it without a notification.
        """
        await self.supersede(session_id, kind)
        return await self._create(session_id, kind, payload, notice, notify=notify)

    async def update(self, approval_id: str, payload: dict[str, JsonValue]) -> Approval | None:
        """Change a pending item in place, without a notification (B177.3.1); None when it
        is no longer pending. Clients take the item by its id, as when it was created.
        """
        approval = await self._store.update_payload(approval_id, payload)
        if approval is not None:
            await self._bus.publish_ephemeral(
                types.APPROVAL_CREATED,
                {"approval": approval.model_dump(mode="json")},
                approval.session_id,
            )
        return approval

    async def resolve(self, approval_id: str, resolution: dict[str, JsonValue]) -> Approval:
        approval = await self._close(approval_id, ApprovalStatus.RESOLVED, resolution)
        if approval is None:
            current = await self._store.get(approval_id)
            msg = f"approval {approval_id!r} is {current.status}"
            raise ApprovalNotPendingError(msg)
        for callback in self._on_resolved:
            await callback(approval)
        return approval

    async def supersede(self, session_id: str, kind: ApprovalKind) -> bool:
        """Whether any was pending."""
        pending = await self._store.pending((kind,), session_id)
        for approval in pending:
            await self._close(approval.id, ApprovalStatus.SUPERSEDED, None)
        return bool(pending)

    async def expire(self, session_id: str, kinds: Sequence[ApprovalKind], reason: str) -> None:
        for approval in await self._store.pending(kinds, session_id):
            await self._close(approval.id, ApprovalStatus.EXPIRED, {"reason": reason})

    async def expire_run(self, run_session_id: str, reason: str) -> None:
        """Expire what a session's run waits on that is listed under its caller (B112)."""
        for approval_id, (owner, run, _) in list(self._waiters.items()):
            if run == run_session_id and owner != run:
                await self._close(approval_id, ApprovalStatus.EXPIRED, {"reason": reason})

    async def expire_stale(self, keep: Collection[str] = ()) -> None:
        """On startup, nothing from before waits on permissions or questions any more;
        reviews stay, and so do the items in `keep`, shown again, and what a run of this
        process already waits on (B177.1).
        """
        for approval in await self._store.pending(BLOCKING):
            if approval.id in keep or approval.id in self._waiters:
                continue
            await self._close(
                approval.id, ApprovalStatus.EXPIRED, {"reason": "the daemon restarted"}
            )

    async def _create(
        self,
        session_id: str,
        kind: ApprovalKind,
        payload: dict[str, JsonValue],
        notice: str,
        *,
        notify: bool = True,
    ) -> Approval:
        approval = await self._store.create(session_id, kind, payload)
        await self._announce(approval, notice, notify=notify)
        return approval

    async def _announce(self, approval: Approval, notice: str, *, notify: bool = True) -> None:
        session_id = approval.session_id
        await self._bus.publish(
            types.APPROVAL_CREATED, {"approval": approval.model_dump(mode="json")}, session_id
        )
        if notify:
            await self._notifier.notify(
                _NOTICE[approval.kind], session_id, approval.repo, approval.title, notice
            )

    async def _close(
        self,
        approval_id: str,
        status: ApprovalStatus,
        resolution: dict[str, JsonValue] | None,
    ) -> Approval | None:
        approval = await self._store.close(approval_id, status, resolution)
        if approval is None:
            return None
        await self._bus.publish(
            types.APPROVAL_RESOLVED,
            {"approval": approval.model_dump(mode="json")},
            approval.session_id,
        )
        waiter = self._waiters.get(approval_id)
        if waiter is not None and not waiter[2].done():
            waiter[2].set_result(approval)
        return approval
