"""Whose a file in a shared in-place folder is (B177.3, B177.3.1, D228).

In-place chats share the project folder with each other and with the user. Every turn
records the files that changed in the folder while it ran, and whether the chat's engine
reported editing each one (`TurnFileChange.reported`). From those records:

- A change the chat's engine reported is that chat's.
- A change no engine reported (a shell command, a script, a formatter) is the chat's whose
  turn was running then. When another chat's turn was running at the same time and the file
  changed in it too, it may be either's: the file is shared. When the other chat reported
  editing it then, it is the other's alone.
- A change no turn explains is the user's when it came while no chat was working there
  (between two turns, or after the last one), and unknown when it is older than what Nest
  recorded or belongs to a chat that is closed now.

A file is shared when anyone besides the chat changed it. Approve holds a shared file back
until the user picks which chat takes it; a rewind that would undo anyone else's edit asks
first. A file only other chats changed is neither in the chat's review nor restored by its
rewind. Records of committed content are marked landed and pruned as reviews read them.
"""

import logging
from collections import defaultdict
from collections.abc import Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path

from nestd.gitops import snapshots
from nestd.gitops.runner import GitError, batches, run_git
from nestd.gitops.safety import HARDENED
from nestd.gitops.snapshots import ABSENT_OID
from nestd.review.diff_parser import parse_raw
from nestd.review.diffs import with_shared_fingerprint
from nestd.review.models import FileDiff, SessionDiff, SharedFileInfo
from nestd.sessions.checkpoints import FileCheckpoints
from nestd.sessions.models import (
    Session,
    SharedFileClaim,
    SharedFilePeer,
    SharedRewindFile,
    TurnFileChange,
)
from nestd.sessions.store import SessionStore

logger = logging.getLogger(__name__)

YOU = SharedFilePeer(kind="you", title="You")
UNKNOWN = SharedFilePeer(kind="unknown", title="Someone else")
# How far back committed content is looked for when a record's commit cannot be read.
_FALLBACK_COMMITS = 500


@dataclass(frozen=True)
class RunningTurn:
    """A chat's turn running in the folder now, as far as it got."""

    session_id: str
    started_at: float
    # The files that changed in the folder since it started.
    changed: frozenset[str]
    # The files its engine reported editing so far.
    reported: frozenset[str]


@dataclass(frozen=True)
class Editors:
    """Who changed a file's uncommitted content."""

    # Open chats, the viewing one included when it did.
    chats: frozenset[str] = frozenset()
    you: bool = False
    unknown: bool = False


@dataclass(frozen=True)
class _Folder:
    """What one check reads of a folder: the records for some paths, the running turns and
    which chats are open.
    """

    records: dict[str, list[TurnFileChange]]
    running: list[RunningTurn]
    titles: dict[str, str]
    head: str


class SharedFiles:
    def __init__(self, store: SessionStore) -> None:
        self._store = store
        self._checkpoints = FileCheckpoints(store)

    async def own_scope(
        self, session: Session, cwd: Path, paths: set[str] | None
    ) -> set[str] | None:
        """`session`'s in-place review scope without the paths that are not its work: where
        its recorded changes all landed, or only other chats changed the file (B177.3.1).
        Paths it has no records of stay, as before B177.3.
        """
        if session.mode != "in_place" or not paths:
            return paths
        folder = await self._read(cwd, paths, head_oids=None)
        return {
            path
            for path in paths
            if not _mine_recorded(folder.records.get(path, []), session.id)
            or session.id in _editors(path, folder, work_oid=None, head_oid=None).chats
        }

    async def changed_by(self, session: Session, cwd: Path, paths: Collection[str]) -> bool:
        """Whether a turn of `session` changed any of `paths`."""
        records = await self._store.turn_file_changes_in(cwd, paths)
        return _mine_recorded(records, session.id)

    async def not_mine(self, session: Session, cwd: Path, paths: Collection[str]) -> set[str]:
        """The paths among `paths` that only other chats changed: a rewind leaves them."""
        if session.mode != "in_place" or not paths:
            return set()
        folder = await self._read(cwd, paths, head_oids=None)
        found: set[str] = set()
        for path in paths:
            chats = _editors(path, folder, work_oid=None, head_oid=None).chats
            if chats and session.id not in chats:
                found.add(path)
        return found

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
        paths = {path for file in diff.files for path in (file.path, file.old_path) if path}
        folder = await self._read(cwd, paths, head_oids=head_oids)
        claims = await self._store.shared_file_claims_in(cwd)
        files = [
            file.model_copy(update={"shared": shared})
            if (shared := _shared_info(session, file, folder, work_oids, head_oids, claims))
            else file
            for file in diff.files
        ]
        return with_shared_fingerprint(diff.model_copy(update={"files": files}))

    async def rewind_conflicts(
        self, session: Session, cwd: Path, event_id: int, paths: Collection[str]
    ) -> list[SharedRewindFile]:
        """Files among `paths` whose restoring to before `event_id` would undo an edit that
        another open chat, the user or someone unknown made after it (B177.3, B177.3.1).
        """
        if session.mode != "in_place" or not paths:
            return []
        after_id = await self._store.snapshot_after_change_id(session.id, event_id)
        if after_id is None:
            return []
        unique = sorted(set(paths))
        folder = await self._read(cwd, unique, head_oids=None, keep_landed=True)
        try:
            work_oids = await snapshots.work_tree_oids(cwd, unique)
            head_oids = await _head_oids(cwd, unique)
        except (GitError, OSError) as error:
            logger.warning("could not read the files of %s for a rewind: %s", cwd, error)
            work_oids, head_oids = {}, {}
        conflicts: list[SharedRewindFile] = []
        for path in unique:
            records = folder.records.get(path, [])
            later = [r for r in records if r.id > after_id]
            known = {r.after_oid for r in records if r.id <= after_id}
            editors = _editors_of(
                path,
                later,
                folder,
                work_oid=work_oids.get(path, ABSENT_OID),
                head_oid=head_oids.get(path, ABSENT_OID),
                known=known,
                check_first=False,
            )
            others = _peers(editors, session.id, folder.titles)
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

    async def _read(
        self,
        cwd: Path,
        paths: Collection[str],
        *,
        head_oids: Mapping[str, str] | None,
        keep_landed: bool = False,
    ) -> _Folder:
        """The records of `paths` in `cwd` with the ones now committed marked landed (and
        left out unless `keep_landed`), the turns running there and the open chats' titles.
        """
        records = await self._store.turn_file_changes_in(cwd, paths)
        head = await snapshots.head_commit(cwd)
        landed = await _newly_landed(cwd, head, records, head_oids)
        if landed or any(r.landed for r in records):
            await self._store.settle_turn_file_changes(cwd, landed)
        running = await self._running(cwd)
        ids = {r.session_id for r in records if r.session_id} | {t.session_id for t in running}
        titles = await self._store.open_session_titles(ids)
        by_path: dict[str, list[TurnFileChange]] = defaultdict(list)
        for record in records:
            is_landed = record.landed or record.id in landed
            # A chat's landed record still says its work on the path is done.
            if keep_landed or not is_landed or record.session_id is not None:
                by_path[record.path].append(record.model_copy(update={"landed": is_landed}))
        return _Folder(
            records=dict(by_path),
            running=[t for t in running if t.session_id in titles],
            titles=titles,
            head=head,
        )

    async def _running(self, cwd: Path) -> list[RunningTurn]:
        found: list[RunningTurn] = []
        for session_id, mark in await self._store.running_turn_marks_in(cwd):
            try:
                changed = await snapshots.changed_since(cwd, mark.commit)
            except (GitError, OSError) as error:
                logger.warning("could not inspect the running turn of %s: %s", session_id, error)
                continue
            found.append(
                RunningTurn(
                    session_id=session_id,
                    started_at=mark.started_at or 0.0,
                    changed=frozenset(changed),
                    reported=frozenset(await self._checkpoints.reported(session_id, mark)),
                )
            )
        return found


def _shared_info(
    session: Session,
    file: FileDiff,
    folder: _Folder,
    work_oids: Mapping[str, str],
    head_oids: Mapping[str, str],
    claims: Mapping[str, SharedFileClaim],
) -> SharedFileInfo | None:
    paths = [file.path] if file.old_path is None else [file.path, file.old_path]
    editors = _merged(
        _editors(
            path,
            folder,
            work_oid=work_oids.get(path, ABSENT_OID),
            head_oid=head_oids.get(path, ABSENT_OID),
        )
        for path in paths
    )
    others = _peers(editors, session.id, folder.titles)
    if not others:
        return None
    content_oid = _file_content_oid(file, work_oids)
    claim = claims.get(file.path)
    owners = {session.id} | {peer.session_id for peer in others if peer.session_id}
    taken_by = (
        claim.session_id
        if claim is not None
        and claim.content_oid == content_oid
        and claim.session_id in owners
        and (claim.session_id == session.id or claim.session_id in folder.titles)
        else None
    )
    return SharedFileInfo(
        others=others,
        taken_by=taken_by,
        taken_by_title=None
        if taken_by is None
        else session.title
        if taken_by == session.id
        else folder.titles[taken_by],
        held_back=taken_by != session.id,
        content_oid=content_oid,
    )


def _editors(path: str, folder: _Folder, work_oid: str | None, head_oid: str | None) -> Editors:
    """Who changed `path`'s uncommitted content; without `work_oid`, by the records alone."""
    records = [r for r in folder.records.get(path, []) if not r.landed]
    known = {r.after_oid for r in folder.records.get(path, []) if r.landed}
    return _editors_of(
        path, records, folder, work_oid=work_oid, head_oid=head_oid, known=known, check_first=True
    )


def _editors_of(
    path: str,
    records: Sequence[TurnFileChange],
    folder: _Folder,
    *,
    work_oid: str | None,
    head_oid: str | None,
    known: set[str],
    check_first: bool,
) -> Editors:
    """Who made the changes `records` (oldest first) describe, and the change since them
    when `work_oid` is given. `known` content needs no explaining; `check_first` says
    whether content the first record started from must be (it was there before Nest kept
    track of the path).
    """
    chats: set[str] = set()
    you = unknown = False
    for index, record in enumerate(records):
        alongside = [
            o for o in records if o.session_id != record.session_id and _overlap(o, record)
        ]
        owners = _owners(path, record, alongside, folder)
        if owners is None:
            unknown = True
        else:
            chats |= owners
        # Content a turn started from that no earlier record explains was changed between
        # turns. Only while HEAD stayed: a commit since may explain it.
        if (
            head_oid is not None
            and record.head_commit == folder.head
            and record.before_oid not in {head_oid, *known, *(r.after_oid for r in records[:index])}
            and not alongside
        ):
            if index > 0:
                you = True
            elif check_first:
                you, unknown = you or bool(known), unknown or not known
    chats.update(turn.session_id for turn in folder.running if path in turn.reported)
    if work_oid is not None and records and work_oid not in {r.after_oid for r in records}:
        live = [turn for turn in folder.running if path in turn.changed]
        if not live:
            you = you or work_oid != head_oid
            unknown = unknown or work_oid == head_oid
        elif not any(path in turn.reported for turn in live):
            chats.update(turn.session_id for turn in live)
    return Editors(chats=frozenset(chats), you=you, unknown=unknown)


def _owners(
    path: str, record: TurnFileChange, alongside: Sequence[TurnFileChange], folder: _Folder
) -> set[str] | None:
    """The open chats whose change `record` may be; None when it is a closed chat's."""
    session_id = record.session_id
    if session_id is None or session_id not in folder.titles:
        return None
    if record.reported:
        return {session_id}
    live = [
        turn
        for turn in folder.running
        if turn.session_id != session_id
        and turn.started_at <= record.ended_at
        and path in turn.changed
    ]
    if any(o.reported for o in alongside) or any(path in turn.reported for turn in live):
        # Another chat reported the edit made while both worked.
        return set()
    return (
        {session_id}
        | {o.session_id for o in alongside if o.session_id in folder.titles}
        | {turn.session_id for turn in live}
    )


def _merged(found: Iterable[Editors]) -> Editors:
    chats: set[str] = set()
    you = unknown = False
    for editors in found:
        chats |= editors.chats
        you = you or editors.you
        unknown = unknown or editors.unknown
    return Editors(chats=frozenset(chats), you=you, unknown=unknown)


def _peers(editors: Editors, session_id: str, titles: Mapping[str, str]) -> list[SharedFilePeer]:
    others = sorted(editors.chats - {session_id}, key=lambda sid: (titles[sid].lower(), sid))
    peers = [SharedFilePeer(session_id=sid, title=titles[sid]) for sid in others]
    if editors.you:
        peers.append(YOU)
    if editors.unknown:
        peers.append(UNKNOWN)
    return peers


def _mine_recorded(records: Sequence[TurnFileChange], session_id: str) -> bool:
    return any(r.session_id == session_id for r in records)


def _overlap(one: TurnFileChange, other: TurnFileChange) -> bool:
    return one.started_at <= other.ended_at and other.started_at <= one.ended_at


def _file_content_oid(file: FileDiff, work_oids: Mapping[str, str]) -> str:
    main = work_oids.get(file.path, ABSENT_OID)
    if file.old_path is None:
        return main
    return f"{main}:{work_oids.get(file.old_path, ABSENT_OID)}"


async def _newly_landed(
    cwd: Path,
    head: str,
    records: Sequence[TurnFileChange],
    head_oids: Mapping[str, str] | None,
) -> set[int]:
    """The ids of the records not marked landed whose content of their path is committed
    now: in HEAD, or in a commit made since the oldest of them. A commit of a path's later
    content also covers every earlier record of that path, whichever chat made it: their
    edits were in the file it committed. One git command per check.
    """
    pending = [r for r in records if not r.landed]
    if not pending or not head:
        return set()
    committed = await _committed_blobs(cwd, head, pending)
    if head_oids is None:
        head_oids = await _head_oids(cwd, sorted({r.path for r in pending}))
    newest: dict[str, int] = {}
    for r in records:
        if r.landed or (
            r.after_oid != ABSENT_OID
            and (
                head_oids.get(r.path) == r.after_oid or r.after_oid in committed.get(r.path, set())
            )
        ):
            newest[r.path] = max(r.id, newest.get(r.path, r.id))
    return {r.id for r in pending if r.id <= newest.get(r.path, -1)}


async def _committed_blobs(
    cwd: Path, head: str, records: Sequence[TurnFileChange]
) -> dict[str, set[str]]:
    """Each path's content committed since the oldest record's commit."""
    oldest = min(records, key=lambda r: r.id).head_commit
    paths = sorted({r.path for r in records})
    base = [*HARDENED, "log", "--format=", "--raw", "-z", "--no-abbrev", "--no-renames"]
    found: dict[str, set[str]] = defaultdict(set)
    for some in batches(paths):
        try:
            out = await run_git([*base, f"{oldest}..{head}" if oldest else head, "--", *some], cwd)
        except GitError:
            # A rewritten or unreachable commit: look back a fixed number of commits.
            try:
                out = await run_git([*base, f"-{_FALLBACK_COMMITS}", head, "--", *some], cwd)
            except GitError as error:
                logger.warning("could not read the commits of %s: %s", cwd, error)
                return {}
        for entry in parse_raw(out):
            found[entry.path].add(entry.new_oid)
    return found


async def _head_oids(cwd: Path, paths: Sequence[str]) -> dict[str, str]:
    """Each path's blob in HEAD; missing ones are left out."""
    if not paths:
        return {}
    try:
        listings = [
            await run_git([*HARDENED, "ls-tree", "-z", "HEAD", "--", *some], cwd)
            for some in batches(paths)
        ]
    except GitError:
        return {}
    found: dict[str, str] = {}
    for line in filter(None, "\0".join(listings).split("\0")):
        meta, _, name = line.partition("\t")
        found[name] = meta.split(" ")[2]
    return found
