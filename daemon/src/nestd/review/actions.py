"""Approve or send feedback on a session's work.

Approving commits, pushes and opens a pull request with the daemon's credentials; the
pending review is resolved only when every step succeeded, so a failure can be retried.

The review covers the changes not committed yet (B58): the agent may commit when the user
asks, and a push sends its commits with Nest's, except for a run that may not push itself
(B159 P-2). Approving waits for the agent's background tasks (BUG-57), and refuses a HEAD
other than the one the review showed and work that differs from the review (its
fingerprint, which covers HEAD and its branch too); the commit is then made of the very
objects that fingerprint was taken of (B159 P-1). A refusal's text is shown to the user as
it is, so it names no API field.
"""

import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import replace
from pathlib import Path
from weakref import WeakValueDictionary

from pydantic import JsonValue

from nestd.approvals.models import ApprovalKind
from nestd.approvals.queue import ApprovalQueue
from nestd.errors import ConflictError, InvalidInputError
from nestd.gitops.remotes import scrub_url
from nestd.issues.message import closing_body
from nestd.prs.monitor import PrMonitor
from nestd.prs.summary import pr_summary
from nestd.repos.service import FALLBACK_BRANCH, RepoService
from nestd.review.checks import index_flagged, uses_lfs
from nestd.review.diffs import ReviewedWork, reviewed_work, session_diff_work
from nestd.review.errors import (
    BackgroundRunningError,
    HeadChangedError,
    IndexFlagsError,
    LfsUnsupportedError,
    NestedRepositoryError,
    ReviewChangedError,
    SharedFilesHeldBackError,
)
from nestd.review.models import ApproveRequest, ClaimSharedFileRequest, SessionDiff
from nestd.review.publish import GitPublisher, PublishPlan, PullRequest
from nestd.review.scope import ReviewScope
from nestd.review.shared import SharedFiles
from nestd.sessions.errors import SessionBusyError
from nestd.sessions.manager import SessionManager
from nestd.sessions.models import IN_FLIGHT, Session
from nestd.sessions.rules import pr_finished, require_open, require_workspace
from nestd.tracking.service import Tracking


class ReviewActions:
    def __init__(
        self,
        *,
        sessions: SessionManager,
        repos: RepoService,
        approvals: ApprovalQueue,
        tracking: Tracking,
        publisher: GitPublisher,
        prs: PrMonitor,
        scope: ReviewScope,
        shared: SharedFiles,
        recheck_repo: Callable[[str], Awaitable[None]] | None = None,
        refresh_review: Callable[[Session], Awaitable[None]] | None = None,
    ) -> None:
        self._scope = scope
        self._shared = shared
        self._recheck_repo = recheck_repo
        self._refresh_review = refresh_review
        self._sessions = sessions
        self._repos = repos
        self._approvals = approvals
        self._tracking = tracking
        self._publisher = publisher
        self._prs = prs
        # One operation per session at a time; a lock goes once nobody holds it (IMP-13).
        self._locks: WeakValueDictionary[str, asyncio.Lock] = WeakValueDictionary()

    async def diff(self, session_id: str) -> SessionDiff:
        session = await self._sessions.get(session_id)
        await self._repos.require_git(session.repo)
        cwd = require_workspace(session)
        return await self._annotated_diff(session, cwd)

    async def claim_shared_file(
        self, session_id: str, request: ClaimSharedFileRequest
    ) -> SessionDiff:
        """Assign a held-back shared file in an in-place review to a chat, or hold it back
        again (B177.3). Returns the refreshed diff for `session_id`.
        """
        session = await self._sessions.get(session_id)
        require_open(session)
        if session.mode != "in_place":
            msg = "shared file ownership applies only to in-place chats"
            raise InvalidInputError(msg)
        await self._repos.require_git(session.repo)
        cwd = require_workspace(session)
        diff = await self._annotated_diff(session, cwd)
        target = next((f for f in diff.files if f.path == request.path), None)
        if target is None or target.shared is None:
            msg = f"not a shared file in this review: {request.path}"
            raise InvalidInputError(msg)
        if request.expected_oid is not None and target.shared.content_oid != request.expected_oid:
            raise ReviewChangedError
        owner = request.owner_session_id
        if owner is not None:
            allowed = {session.id} | {
                peer.session_id for peer in target.shared.others if peer.session_id is not None
            }
            if owner not in allowed:
                msg = f"chat {owner!r} is not among the chats sharing {request.path}"
                raise InvalidInputError(msg)
        await self._shared.set_claim(
            cwd,
            request.path,
            owner,
            target.shared.content_oid,
            diff.head.commit or "",
        )
        if owner is not None and owner != session.id and self._refresh_review is not None:
            peer = await self._sessions.get(owner)
            if (
                peer.archived_at is None
                and peer.state not in IN_FLIGHT
                and not self._sessions.busy(peer.id)
                and await self._approvals.pending(peer.id, ApprovalKind.REVIEW) is None
            ):
                await self._refresh_review(peer)
        if self._recheck_repo is not None:
            await self._recheck_repo(session.repo)
        return await self._annotated_diff(session, cwd)

    async def _annotated_diff(self, session: Session, cwd: Path) -> SessionDiff:
        include_oids = session.mode == "in_place"
        work = await session_diff_work(
            cwd, only=await self._scope.paths(session, cwd), include_oids=include_oids
        )
        if not include_oids:
            return work.diff
        return await self._shared.annotate(session, cwd, work.diff, work.work_oids, work.head_oids)

    async def approve(self, session_id: str, request: ApproveRequest) -> Session:
        # Refused, in this order (409 unless noted): a turn still running; background tasks
        # (`background_running`); a missing working folder; not a git project; HEAD moved
        # since the review (`head_changed`); work that differs from the review
        # (`review_changed`); git-lfs (`lfs_unsupported`); an invalid request (422, or 409
        # for a pull request from a chat in the checkout); a nested repository among the
        # files to commit (`nested_repository`); index flags on them (`index_flags`); a
        # remote URL to confirm that origin does not push to (`remote_changed`); then the
        # publisher's own checks, in `GitPublisher.publish`.
        async with self._lock(session_id), self._sessions.publishing(session_id):
            session = await self._idle(session_id)
            cwd = require_workspace(session)
            await self._repos.require_git(session.repo)
            work = await reviewed_work(cwd, only=await self._scope.paths(session, cwd))
            diff = (
                await self._shared.annotate(session, cwd, work.diff, work.work_oids, work.head_oids)
                if session.mode == "in_place"
                else work.diff
            )
            if request.expected_head is not None and diff.head.commit != request.expected_head:
                raise HeadChangedError
            if diff.fingerprint != request.expected_fingerprint:
                raise ReviewChangedError
            if await uses_lfs(cwd):
                raise LfsUnsupportedError
            plan = await self._plan(session, request, work)
            await self._require_committable(cwd, diff, plan)
            if plan.push:
                plan = replace(plan, remote_url=await self._remote_url(session, request))
            had_pr = session.pr_url is not None and not pr_finished(session)
            session = await self._publisher.publish(session, plan)
            if plan.push and had_pr and session.commit_sha is not None:
                # The agent's work for the review comments it was sent is on the pull
                # request now (B101).
                await self._prs.reply_addressed(session_id, session.commit_sha)
            if plan.push and session.pr_url is not None:
                # A new pull request, or new commits on one: read it without waiting.
                self._prs.check_soon(session_id)
            if session.mode == "in_place" and plan.paths:
                await self._shared.clear_committed(cwd, plan.paths)
            await self._resolve_review(
                session_id,
                {
                    "action": "approved",
                    "commit_sha": session.commit_sha,
                    "pushed": request.push,
                    "pr_url": session.pr_url,
                },
            )
            if session.mode == "in_place":
                committed = set(plan.paths or ())
                unassigned_left = any(
                    f.path not in committed and f.shared is not None and f.shared.taken_by is None
                    for f in diff.files
                )
                if unassigned_left and self._refresh_review is not None:
                    await self._refresh_review(session)
                if self._recheck_repo is not None:
                    await self._recheck_repo(session.repo)
            return session

    async def feedback(self, session_id: str, text: str) -> Session:
        """Send the user's note into the same session; a turn that changes the work replaces
        the review (B56).
        """
        return await self._sessions.send(session_id, text, [])

    async def _idle(self, session_id: str) -> Session:
        session = await self._sessions.get(session_id)
        require_open(session)
        if session.state in IN_FLIGHT or self._sessions.busy(session_id):
            msg = f"session {session_id!r} is working; wait until its turn ends"
            raise SessionBusyError(msg)
        if self._sessions.background_running(session_id):
            raise BackgroundRunningError
        return session

    async def _plan(
        self, session: Session, request: ApproveRequest, work: ReviewedWork
    ) -> PublishPlan:
        diff = work.diff
        if request.open_pr and not request.push:
            msg = "opening a pull request needs push"
            raise InvalidInputError(msg)
        if session.mode == "in_place":
            if request.open_pr:
                msg = (
                    "A chat that works in your checkout pushes without a pull request; turn "
                    "off opening one."
                )
                raise ConflictError(msg)
            paths = self._chosen_paths(diff, request.files)
            return PublishPlan(
                message=request.commit_message,
                head=diff.head.commit,
                branch=diff.head.branch,
                entries=tuple(work.entries),
                paths=paths,
                push=request.push,
                pull_request=None,
            )
        if request.files is not None:
            msg = "files applies to in-place sessions; a worktree session commits all its work"
            raise InvalidInputError(msg)
        pull_request = None
        if request.open_pr:
            body = request.pr_body or await self._default_body(session)
            if session.issue is not None:
                # Merging closes the issue the chat started from (B101).
                body = closing_body(body, session.issue.number)
            pull_request = PullRequest(
                base=await self._pr_base(session),
                title=request.pr_title or session.title,
                body=body,
                summary=await self._pr_summary(session, diff),
            )
        return PublishPlan(
            message=request.commit_message,
            head=diff.head.commit,
            branch=diff.head.branch,
            entries=tuple(work.entries),
            paths=None,
            push=request.push,
            pull_request=pull_request,
        )

    async def _pr_base(self, session: Session) -> str:
        """The default branch, or for a stacked chat the branch under it while that one's
        pull request is open (B149).
        """
        default = self._repos.get(session.repo).default_branch or FALLBACK_BRANCH
        stack = session.stack
        if stack is None or stack.parent is None or stack.parent_branch is None:
            return default
        if stack.restack is not None:
            msg = "This chat's branch waits to move onto its new base: rebase and push it first."
            raise ConflictError(msg)
        parent = await self._sessions.get(stack.parent)
        if parent.pr_url is None:
            msg = (
                f"This chat starts from the branch of “{parent.title}”: open that chat's pull "
                "request first."
            )
            raise ConflictError(msg)
        if parent.pr is not None and parent.pr.state == "closed":
            msg = f"The pull request of “{parent.title}”, which this chat starts from, was closed."
            raise ConflictError(msg)
        return stack.parent_branch

    async def _require_committable(self, cwd: Path, diff: SessionDiff, plan: PublishPlan) -> None:
        """Refuse a nested repository, index flags, or a held-back shared file among the
        files to commit.
        """
        if plan.paths is None:
            paths = {path for f in diff.files for path in (f.path, f.old_path) if path}
        else:
            paths = set(plan.paths)
        nested = sorted(f.path for f in diff.files if f.nested_repository and f.path in paths)
        if nested:
            raise NestedRepositoryError(nested)
        flagged = await index_flagged(cwd, paths)
        if flagged:
            raise IndexFlagsError(flagged)
        held_back = sorted(
            f.path
            for f in diff.files
            if f.shared is not None and f.shared.held_back and f.path in paths
        )
        if held_back:
            raise SharedFilesHeldBackError(held_back)

    async def _remote_url(self, session: Session, request: ApproveRequest) -> str | None:
        """The URL origin may push to; one the user confirms now is checked and kept."""
        confirmed = request.confirm_remote_url
        if confirmed is None:
            return self._repos.get(session.repo).remote_url
        confirmed = scrub_url(confirmed)
        await self._publisher.require_remote(session, confirmed)
        self._repos.confirm_remote_url(session.repo, confirmed)
        return confirmed

    def _chosen_paths(self, diff: SessionDiff, files: list[str] | None) -> list[str]:
        if not files:
            msg = "in-place sessions commit only the files listed in files"
            raise InvalidInputError(msg)
        changed = {f.path: f for f in diff.files}
        unknown = sorted(set(files) - changed.keys())
        if unknown:
            msg = f"not changed in this session: {', '.join(unknown)}"
            raise InvalidInputError(msg)
        # A renamed file's old path goes with it, so the whole rename is committed.
        return sorted({path for f in files for path in (f, changed[f].old_path) if path})

    async def _pr_summary(self, session: Session, diff: SessionDiff) -> str:
        """The pending review's summary text and the whole work's diff stats."""
        review = await self._approvals.pending(session.id, ApprovalKind.REVIEW)
        text = None if review is None else review.payload.get("summary")
        if not isinstance(text, str):
            text = await self._tracking.summary(session.id)
        return pr_summary(text, diff.stats)

    async def _default_body(self, session: Session) -> str:
        summary = await self._tracking.summary(session.id)
        return f"{session.title}\n\n{summary}" if summary else session.title

    async def _resolve_review(self, session_id: str, resolution: dict[str, JsonValue]) -> None:
        review = await self._approvals.pending(session_id, ApprovalKind.REVIEW)
        if review is not None:
            await self._approvals.resolve(review.id, resolution)

    def _lock(self, session_id: str) -> asyncio.Lock:
        return self._locks.setdefault(session_id, asyncio.Lock())
