"""Shared-file overlap detection and per-file ownership for in-place chats (B177.3).

When two in-place chats (or a chat and the user) change the same file in one folder before
it is committed:
- Both reviews mark the file shared, naming the other chat(s) and/or "You".
- Approve holds shared files back until the user explicitly picks which chat takes each file.
- A rewind that would overwrite another chat's (or the user's) edit in a shared file asks
  first and names who else edited it.

Detection relies purely on the git snapshots taken at turn start and turn end (so edits made
by shell commands count identically to edits made by agent file tools).
"""

import logging
from collections import defaultdict
from collections.abc import Collection, Mapping
from pathlib import Path

from nestd.gitops import snapshots
from nestd.gitops.runner import GitError, run_git
from nestd.gitops.safety import HARDENED
from nestd.gitops.snapshots import ABSENT_OID
from nestd.review.diffs import with_shared_fingerprint
from nestd.review.models import FileDiff, SessionDiff, SharedFileInfo
from nestd.sessions.models import (
    Session,
    SharedFileClaim,
    SharedFilePeer,
    SharedRewindFile,
    TurnFileChange,
)
from nestd.sessions.store import SessionStore

logger = logging.getLogger(__name__)

USER_LABEL = "You"


class SharedFiles:
    def __init__(self, store: SessionStore) -> None:
        self._store = store

    async def unlanded_scope(
        self, session: Session, cwd: Path, paths: set[str] | None
    ) -> set[str] | None:
        """Drop paths from `session`'s in-place scope whose recorded turns have all already
        landed in HEAD, so a later edit by another chat does not reopen them here (B177.3).
        """
        if session.mode != "in_place" or not paths:
            return paths
        changes = [
            c
            for c in await self._store.turn_file_changes_in(cwd, paths)
            if c.session_id == session.id
        ]
        if not changes:
            return paths
        current_head = await snapshots.head_commit(cwd)
        landed_by_head = await _landed_paths_by_head(cwd, current_head, changes)
        recorded_paths = {c.path for c in changes}
        active_paths = {
            c.path
            for c in changes
            if not _is_landed(c, current_head, landed_by_head, head_oids=None)
        }
        # Only prune paths we have turn records for; older paths with no records stay as before.
        pruned = recorded_paths - active_paths
        return paths - pruned if pruned else paths

    async def annotate(
        self,
        session: Session,
        cwd: Path,
        diff: SessionDiff,
        work_oids: Mapping[str, str],
        head_oids: Mapping[str, str],
    ) -> SessionDiff:
        """Mark shared files on an in-place `SessionDiff` and attach saved per-file claims."""
        if session.mode != "in_place" or not diff.files:
            return diff

        diff_paths = {
            path for file in diff.files for path in (file.path, file.old_path) if path is not None
        }
        all_changes = await self._store.turn_file_changes_in(cwd, diff_paths)
        running_marks = await self._store.running_turn_marks_in(cwd, exclude_session=session.id)
        claims = await self._store.shared_file_claims_in(cwd)

        candidate_ids = (
            {c.session_id for c in all_changes}
            | {sid for sid, _ in running_marks}
            | {claim.session_id for claim in claims.values()}
            | {session.id}
        )
        open_titles = await self._store.open_session_titles(candidate_ids)

        current_head = diff.head.commit or ""
        landed_by_head = await _landed_paths_by_head(cwd, current_head, all_changes)
        claim_landed_heads = await _landed_claim_paths(cwd, current_head, claims)

        # Active (unlanded) turn changes by open chats, grouped by path.
        by_path: dict[str, list[TurnFileChange]] = defaultdict(list)
        for change in all_changes:
            if change.session_id not in open_titles:
                continue
            if _is_landed(change, current_head, landed_by_head, head_oids=head_oids):
                continue
            by_path[change.path].append(change)

        # Running turns of other open chats in the same folder that already touched these paths.
        running_by_path: dict[str, set[str]] = defaultdict(set)
        for other_id, mark in running_marks:
            if other_id not in open_titles:
                continue
            try:
                touched = await snapshots.changed_since(cwd, mark.commit)
            except (GitError, OSError) as error:
                logger.warning("could not inspect running turn of %s: %s", other_id, error)
                continue
            for path in touched:
                if path in diff_paths:
                    running_by_path[path].add(other_id)

        annotated: list[FileDiff] = []
        for file in diff.files:
            shared = _shared_info_for_file(
                session=session,
                file=file,
                by_path=by_path,
                running_by_path=running_by_path,
                work_oids=work_oids,
                head_oids=head_oids,
                open_titles=open_titles,
                claims=claims,
                current_head=current_head,
                claim_landed_heads=claim_landed_heads,
            )
            annotated.append(
                file.model_copy(update={"shared": shared}) if shared is not None else file
            )

        return with_shared_fingerprint(diff.model_copy(update={"files": annotated}))

    async def rewind_conflicts(
        self,
        session: Session,
        cwd: Path,
        event_id: int,
        message_ts: float,
        paths: Collection[str],
    ) -> list[SharedRewindFile]:
        """Files among `paths` whose restoration to before `event_id` would undo another
        open chat's or the user's edit in `cwd` (B177.3).
        """
        if session.mode != "in_place" or not paths:
            return []
        unique = sorted(set(paths))
        after_id = await self._store.snapshot_after_change_id(session.id, event_id)
        if after_id is None:
            return []
        snap_ts = await self._store.snapshot_started_at(session.id, event_id)
        if snap_ts is None:
            snap_ts = message_ts

        all_changes = await self._store.turn_file_changes_in(cwd, unique)
        running_marks = await self._store.running_turn_marks_in(cwd, exclude_session=session.id)
        candidate_ids = (
            {c.session_id for c in all_changes} | {sid for sid, _ in running_marks} | {session.id}
        )
        open_titles = await self._store.open_session_titles(candidate_ids)

        running_by_path: dict[str, set[str]] = defaultdict(set)
        for other_id, mark in running_marks:
            if other_id not in open_titles:
                continue
            try:
                touched = await snapshots.changed_since(cwd, mark.commit)
            except (GitError, OSError) as error:
                logger.warning("could not inspect running turn of %s: %s", other_id, error)
                continue
            for path in touched:
                if path in unique:
                    running_by_path[path].add(other_id)

        try:
            current_oids = await snapshots.work_tree_oids(cwd, unique)
        except (GitError, OSError) as error:
            logger.warning("could not read work-tree OIDs for rewind in %s: %s", cwd, error)
            current_oids = {}

        by_path: dict[str, list[TurnFileChange]] = defaultdict(list)
        for change in all_changes:
            by_path[change.path].append(change)

        conflicts: list[SharedRewindFile] = []
        for path in unique:
            records = [c for c in by_path.get(path, []) if c.id > after_id]
            other_ids: set[str] = set(running_by_path.get(path, set()))
            for record in records:
                if record.session_id != session.id and record.session_id in open_titles:
                    other_ids.add(record.session_id)

            user_touched = False
            if path in current_oids and records:
                current_oid = current_oids[path]
                latest_afters = {r.after_oid for r in records}
                if (
                    current_oid not in latest_afters and not running_by_path.get(path)
                ) or _has_mid_turn_user_gap(records, snap_ts):
                    user_touched = True

            others = [
                SharedFilePeer(session_id=oid, title=open_titles[oid])
                for oid in _sorted_open_ids(other_ids, open_titles)
            ]
            if user_touched:
                others.append(SharedFilePeer(session_id=None, title=USER_LABEL))
            if others:
                conflicts.append(SharedRewindFile(path=path, others=others))
        return conflicts

    async def set_claim(
        self,
        cwd: Path,
        path: str,
        owner_session_id: str | None,
        content_oid: str,
        head_commit: str,
    ) -> None:
        """Persist or clear which chat takes a held-back shared file."""
        if owner_session_id is None:
            await self._store.clear_shared_file_claims(cwd, [path])
        else:
            await self._store.set_shared_file_claim(
                cwd, path, owner_session_id, content_oid, head_commit
            )

    async def clear_committed(self, cwd: Path, paths: Collection[str]) -> None:
        """Clear saved shared-file claims for paths that were just committed."""
        await self._store.clear_shared_file_claims(cwd, paths)


def _shared_info_for_file(
    *,
    session: Session,
    file: FileDiff,
    by_path: Mapping[str, list[TurnFileChange]],
    running_by_path: Mapping[str, set[str]],
    work_oids: Mapping[str, str],
    head_oids: Mapping[str, str],
    open_titles: Mapping[str, str],
    claims: Mapping[str, SharedFileClaim],
    current_head: str,
    claim_landed_heads: Mapping[str, set[str]],
) -> SharedFileInfo | None:
    paths = [file.path] if file.old_path is None else [file.path, file.old_path]
    other_ids: set[str] = set()
    user_touched = False

    for path in paths:
        records = by_path.get(path, [])
        running = running_by_path.get(path, set())
        other_ids |= running
        for record in records:
            if record.session_id != session.id:
                other_ids.add(record.session_id)
        if records:
            h_oid = head_oids.get(path, ABSENT_OID)
            w_oid = work_oids.get(path, ABSENT_OID)
            if _user_edited_path(records, h_oid, w_oid, has_running=bool(running)):
                user_touched = True

    others = [
        SharedFilePeer(session_id=oid, title=open_titles[oid])
        for oid in _sorted_open_ids(other_ids, open_titles)
    ]
    if user_touched:
        others.append(SharedFilePeer(session_id=None, title=USER_LABEL))
    if not others:
        return None

    content_oid = _file_content_oid(file, work_oids)
    claim = claims.get(file.path)
    taken_by: str | None = None
    taken_by_title: str | None = None
    if claim is not None and _claim_is_valid(
        claim=claim,
        content_oid=content_oid,
        current_head=current_head,
        claim_landed_heads=claim_landed_heads,
        allowed_owners={session.id} | other_ids,
        open_titles=open_titles,
    ):
        taken_by = claim.session_id
        taken_by_title = session.title if taken_by == session.id else open_titles[taken_by]

    return SharedFileInfo(
        others=others,
        taken_by=taken_by,
        taken_by_title=taken_by_title,
        held_back=taken_by != session.id,
        content_oid=content_oid,
    )


def _file_content_oid(file: FileDiff, work_oids: Mapping[str, str]) -> str:
    main = work_oids.get(file.path, ABSENT_OID)
    if file.old_path is None:
        return main
    return f"{main}:{work_oids.get(file.old_path, ABSENT_OID)}"


def _claim_is_valid(
    *,
    claim: SharedFileClaim,
    content_oid: str,
    current_head: str,
    claim_landed_heads: Mapping[str, set[str]],
    allowed_owners: set[str],
    open_titles: Mapping[str, str],
) -> bool:
    if claim.content_oid != content_oid:
        return False
    if claim.session_id not in allowed_owners or claim.session_id not in open_titles:
        return False
    return not (
        claim.head_commit != current_head
        and claim.path in claim_landed_heads.get(claim.head_commit, set())
    )


def _user_edited_path(
    records: list[TurnFileChange], head_oid: str, work_oid: str, *, has_running: bool
) -> bool:
    """Whether the blob chain proves an edit outside any chat's recorded turn:
    - a pre-existing or between-turns uncommitted edit (`before_oid` unexplained), or
    - a post-turn edit (`work_oid` differs from every recorded `after_oid`).
    """
    for index, record in enumerate(records):
        if record.before_oid == head_oid:
            continue
        earlier = records[:index]
        from_earlier = any(prev.after_oid == record.before_oid for prev in earlier)
        overlapped = any(
            other.id != record.id and other.started_at <= record.started_at <= other.ended_at
            for other in records
        )
        if not from_earlier and not overlapped:
            return True
    return not has_running and work_oid not in {r.after_oid for r in records}


def _has_mid_turn_user_gap(records: list[TurnFileChange], snap_ts: float) -> bool:
    """Whether an edit outside any chat happened between two recorded turns after `snap_ts`."""
    for index, record in enumerate(records):
        if index == 0 or record.started_at <= snap_ts:
            continue
        earlier = records[:index]
        from_earlier = any(prev.after_oid == record.before_oid for prev in earlier)
        overlapped = any(
            other.id != record.id and other.started_at <= record.started_at <= other.ended_at
            for other in records
        )
        if not from_earlier and not overlapped:
            return True
    return False


def _is_landed(
    change: TurnFileChange,
    current_head: str,
    landed_by_head: Mapping[str, set[str]],
    *,
    head_oids: Mapping[str, str] | None,
) -> bool:
    if change.head_commit == current_head:
        return False
    if change.path in landed_by_head.get(change.head_commit, set()):
        return True
    return head_oids is not None and head_oids.get(change.path, ABSENT_OID) == change.after_oid


async def _landed_paths_by_head(
    cwd: Path, current_head: str, changes: Collection[TurnFileChange]
) -> dict[str, set[str]]:
    """For each distinct `head_commit != current_head`, which paths among `changes` were
    committed between `head_commit` and `current_head`.
    """
    if not current_head:
        return {}
    by_head: dict[str, set[str]] = defaultdict(set)
    for change in changes:
        if change.head_commit != current_head:
            by_head[change.head_commit].add(change.path)
    return await _committed_paths_since(cwd, current_head, by_head)


async def _landed_claim_paths(
    cwd: Path, current_head: str, claims: Mapping[str, SharedFileClaim]
) -> dict[str, set[str]]:
    if not current_head:
        return {}
    by_head: dict[str, set[str]] = defaultdict(set)
    for claim in claims.values():
        if claim.head_commit != current_head:
            by_head[claim.head_commit].add(claim.path)
    return await _committed_paths_since(cwd, current_head, by_head)


async def _committed_paths_since(
    cwd: Path, current_head: str, by_head: Mapping[str, set[str]]
) -> dict[str, set[str]]:
    landed: dict[str, set[str]] = {}
    for old_head, paths in by_head.items():
        if not paths:
            continue
        rev_range = f"{old_head}..{current_head}" if old_head else current_head
        try:
            out = await run_git(
                [
                    *HARDENED,
                    "log",
                    "--format=",
                    "--name-only",
                    "-z",
                    rev_range,
                    "--",
                    *sorted(paths),
                ],
                cwd,
            )
        except GitError:
            # Rewritten or unreachable old head; caller falls back to comparing HEAD blob OID.
            landed[old_head] = set()
            continue
        landed[old_head] = {p for p in out.split("\0") if p}
    return landed


def _sorted_open_ids(ids: Collection[str], open_titles: Mapping[str, str]) -> list[str]:
    present = [sid for sid in ids if sid in open_titles]
    present.sort(key=lambda sid: (open_titles[sid].lower(), sid))
    return present
