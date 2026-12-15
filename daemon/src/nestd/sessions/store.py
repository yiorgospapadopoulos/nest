"""Session rows in SQLite."""

import asyncio
import json
import sqlite3
from collections.abc import Collection
from datetime import datetime
from pathlib import Path
from uuid import uuid4

from pydantic import BaseModel

from nestd.clock import Clock
from nestd.events.types import SESSION_MESSAGE, SESSION_STATE, SESSION_USER_MESSAGE
from nestd.providers.base import FILE_EDIT_TOOLS
from nestd.prs.models import PrReview, PrStatus
from nestd.sessions.errors import SessionNotFoundError
from nestd.sessions.models import (
    IN_FLIGHT,
    LimitPause,
    NewSession,
    Session,
    SessionState,
    SharedFileClaim,
    TurnFileChange,
    TurnMark,
)
from nestd.storage.db import Database
from nestd.stuck.models import StuckFlag


class SessionStore:
    def __init__(self, db: Database, clock: Clock) -> None:
        self._db = db
        self._clock = clock

    def now(self) -> float:
        """Current UTC epoch seconds from the store's clock."""
        return self._clock.now().timestamp()

    async def create(
        self, new: NewSession, branch: str | None = None, worktree_path: Path | None = None
    ) -> Session:
        """`branch` is a worktree chat's branch name asked for before its worktree exists,
        or with `worktree_path` the branch of the existing worktree it joins (B96).
        """
        now = self._clock.now()
        session = Session(
            **new.model_dump(),
            id=uuid4().hex,
            state=SessionState.STARTING,
            worktree_path=worktree_path,
            branch=branch,
            provider_session_id=None,
            created_at=now,
            updated_at=now,
            last_error=None,
        )
        values = {name: _column(value) for name, value in session.model_dump().items()}
        columns = ", ".join(values)
        placeholders = ", ".join("?" for _ in values)
        await self._db.execute(
            f"INSERT INTO sessions ({columns}) VALUES ({placeholders})",  # noqa: S608
            tuple(values.values()),
        )
        return session

    async def get(self, session_id: str) -> Session:
        row = await self._db.fetch_one("SELECT * FROM sessions WHERE id = ?", (session_id,))
        if row is None:
            msg = f"unknown session {session_id!r}"
            raise SessionNotFoundError(msg)
        return _session(row)

    async def list_sessions(self, repo: str | None = None, archived: bool = False) -> list[Session]:
        """Pinned first, then most recently updated; archived or not, optionally of one repo.
        Pixie chats are never listed here (D072).
        """
        rows = await self._db.fetch_all(
            "SELECT * FROM sessions WHERE (? IS NULL OR repo = ?) AND (archived_at IS NOT NULL) = ?"
            " AND pixie_id IS NULL ORDER BY pinned DESC, updated_at DESC, rowid DESC",
            (repo, repo, archived),
        )
        return [_session(row) for row in rows]

    async def worktree_bases(self, repo: str) -> dict[Path, str]:
        """The commit each worktree chat of the repo started from, by worktree path; closed,
        archived and pixie chats included, and the worktrees chats left (B119).
        """
        rows = await self._db.fetch_all(
            "SELECT worktree_path, base_ref, earlier_worktrees FROM sessions WHERE repo = ?",
            (repo,),
        )
        bases: dict[Path, str] = {
            Path(entry["path"]): entry["base_ref"]
            for row in rows
            for entry in json.loads(row["earlier_worktrees"])
            if entry["base_ref"] is not None
        }
        for row in rows:
            if row["worktree_path"] is not None and row["base_ref"] is not None:
                bases[Path(row["worktree_path"])] = row["base_ref"]
        return bases

    async def worktree_removed(self, repo: str, path: Path) -> list[str]:
        """Mark the worktree deleted in the chats of `repo` that left it; returns those
        chats (B119).
        """
        target = await asyncio.to_thread(path.resolve)
        changed: list[str] = []
        async with self._db.transaction() as tx:
            rows = await tx.fetch_all(
                "SELECT id, earlier_worktrees FROM sessions WHERE repo = ?"
                " AND earlier_worktrees != '[]'",
                (repo,),
            )
            for row in rows:
                entries = json.loads(row["earlier_worktrees"])
                paths = [entry["path"] for entry in entries]
                same = await asyncio.to_thread(_at, target, paths)
                kept = [e for e, here in zip(entries, same, strict=True) if here]
                if not any(entry["state"] == "kept" for entry in kept):
                    continue
                for entry in kept:
                    entry["state"] = "deleted"
                await tx.execute(
                    "UPDATE sessions SET earlier_worktrees = ? WHERE id = ?",
                    (json.dumps(entries), row["id"]),
                )
                changed.append(row["id"])
        return changed

    async def called_followed(self, caller: str, cwd: Path) -> None:
        """The pixies the chat called work in its folder, so they move with it (B119)."""
        await self._db.execute(
            "UPDATE sessions SET cwd = ? WHERE called_by = ? AND state != ?",
            (str(cwd), caller, SessionState.CLOSED.value),
        )

    async def pending_worktree_changes(self) -> list[str]:
        """The open chats with worktree changes waiting, as after a restart (B119)."""
        rows = await self._db.fetch_all(
            "SELECT id FROM sessions WHERE pending_worktree IS NOT NULL AND state != ?",
            (SessionState.CLOSED.value,),
        )
        return [row["id"] for row in rows]

    async def worktree_users(self, excluding: Collection[str]) -> list[Path]:
        """The worktree path of each session that is not closed and not in `excluding`."""
        rows = await self._db.fetch_all(
            "SELECT id, worktree_path FROM sessions WHERE worktree_path IS NOT NULL AND state != ?",
            (SessionState.CLOSED.value,),
        )
        return [Path(row["worktree_path"]) for row in rows if row["id"] not in excluding]

    async def provider_session_ids(self) -> set[str]:
        """The engine session ids of every session, archived and closed ones included, and
        those they had before their conversation was cleared.
        """
        rows = await self._db.fetch_all(
            "SELECT provider_session_id FROM sessions WHERE provider_session_id IS NOT NULL"
            " UNION SELECT provider_session_id FROM earlier_provider_sessions"
        )
        return {row["provider_session_id"] for row in rows}

    async def find_by_provider_session(self, provider_session_id: str) -> Session | None:
        row = await self._db.fetch_one(
            "SELECT * FROM sessions WHERE provider_session_id = ? OR id IN"
            " (SELECT session_id FROM earlier_provider_sessions WHERE provider_session_id = ?)"
            " ORDER BY rowid LIMIT 1",
            (provider_session_id, provider_session_id),
        )
        return None if row is None else _session(row)

    async def keep_earlier_provider_session(
        self, session_id: str, provider_session_id: str
    ) -> None:
        """The session's conversation was cleared and continues under a new engine id."""
        await self._db.execute(
            "INSERT OR IGNORE INTO earlier_provider_sessions (provider_session_id, session_id)"
            " VALUES (?, ?)",
            (provider_session_id, session_id),
        )

    async def update(self, session_id: str, **changes: object) -> Session:
        changes["updated_at"] = self._clock.now()
        # Column names come from code, never from requests.
        assignments = ", ".join(f"{name} = ?" for name in changes)
        await self._db.execute(
            f"UPDATE sessions SET {assignments} WHERE id = ?",  # noqa: S608
            (*(_column(value) for value in changes.values()), session_id),
        )
        return await self.get(session_id)

    async def adopt_title(self, session_id: str, title: str) -> Session | None:
        """The chat's real name replaces the quick one; None once it has another, even one
        set a moment ago (B125).
        """
        rows = await self._db.fetch_all(
            "UPDATE sessions SET title = ?, title_pending = 0, updated_at = ?"
            " WHERE id = ? AND title_pending = 1 RETURNING *",
            (title, _column(self._clock.now()), session_id),
        )
        return _session(rows[0]) if rows else None

    async def end_naming(self, session_id: str) -> Session | None:
        """No name came: the chat shows its quick one. None when it was already settled."""
        rows = await self._db.fetch_all(
            "UPDATE sessions SET title_pending = 0 WHERE id = ? AND title_pending = 1 RETURNING *",
            (session_id,),
        )
        return _session(rows[0]) if rows else None

    async def end_all_naming(self) -> None:
        """Nothing is naming a chat when the daemon starts."""
        await self._db.execute("UPDATE sessions SET title_pending = 0 WHERE title_pending = 1")

    async def set_pr(self, session_id: str, pr: PrStatus) -> Session:
        """Store the pull request's status without moving the session up the list."""
        await self._db.execute(
            "UPDATE sessions SET pr = ? WHERE id = ?", (pr.model_dump_json(), session_id)
        )
        return await self.get(session_id)

    async def set_quietly(self, session_id: str, **changes: object) -> Session:
        """Store changes without moving the session up the list."""
        # Column names come from code, never from requests.
        assignments = ", ".join(f"{name} = ?" for name in changes)
        await self._db.execute(
            f"UPDATE sessions SET {assignments} WHERE id = ?",  # noqa: S608
            (*(_column(value) for value in changes.values()), session_id),
        )
        return await self.get(session_id)

    async def set_review(self, session_id: str, review: PrReview) -> Session:
        """Store the pull request's review comments without moving the session up the list."""
        await self._db.execute(
            "UPDATE sessions SET review = ? WHERE id = ?", (review.model_dump_json(), session_id)
        )
        return await self.get(session_id)

    async def set_stuck(self, session_id: str, flag: StuckFlag | None) -> Session:
        """Store why the session looks stuck (None: it does not) without reordering it."""
        await self._db.execute(
            "UPDATE sessions SET stuck = ? WHERE id = ?",
            (None if flag is None else flag.model_dump_json(), session_id),
        )
        return await self.get(session_id)

    async def clear_stuck(self) -> list[str]:
        """Clear every stuck flag, as after a restart; returns the sessions that had one."""
        rows = await self._db.fetch_all(
            "UPDATE sessions SET stuck = NULL WHERE stuck IS NOT NULL RETURNING id"
        )
        return [row["id"] for row in rows]

    async def autopilots(self) -> list[str]:
        """The chats with an Autopilot run in progress."""
        rows = await self._db.fetch_all(
            "SELECT id FROM sessions WHERE autopilot IS NOT NULL ORDER BY rowid"
        )
        return [row["id"] for row in rows]

    async def limit_pauses(self) -> list[tuple[str, LimitPause]]:
        """The chats paused at the usage limit, with their pauses (B78)."""
        rows = await self._db.fetch_all(
            "SELECT id, limit_pause FROM sessions WHERE limit_pause IS NOT NULL ORDER BY rowid"
        )
        return [(row["id"], LimitPause.model_validate_json(row["limit_pause"])) for row in rows]

    async def with_prs(self, repo: str | None = None) -> list[Session]:
        """Sessions with a pull request, newest first, optionally of one repo."""
        rows = await self._db.fetch_all(
            "SELECT * FROM sessions WHERE pr_url IS NOT NULL AND (? IS NULL OR repo = ?)"
            " ORDER BY created_at DESC, rowid DESC",
            (repo, repo),
        )
        return [_session(row) for row in rows]

    async def chat_on_branch(self, repo: str, branch: str) -> Session | None:
        """The open worktree chat of the repo on `branch`, one with a pull request first,
        then the newest; a chat stacked on another starts from it (B149).
        """
        rows = await self._db.fetch_all(
            "SELECT * FROM sessions WHERE repo = ? AND branch = ? AND mode = 'worktree'"
            " AND state != ? AND archived_at IS NULL"
            " ORDER BY pr_url IS NULL, created_at DESC, rowid DESC LIMIT 1",
            (repo, branch, SessionState.CLOSED),
        )
        return _session(rows[0]) if rows else None

    async def writing_guides(self) -> list[str]:
        """Sessions whose review guide was being written (B149)."""
        rows = await self._db.fetch_all(
            "SELECT id FROM sessions WHERE json_extract(pr_guide, '$.state') = 'writing'"
        )
        return [str(row["id"]) for row in rows]

    async def stacked_on(self, session_id: str) -> list[Session]:
        """The open chats whose branch starts from the session's, oldest first (B149)."""
        rows = await self._db.fetch_all(
            "SELECT * FROM sessions WHERE json_extract(stack, '$.parent') = ? AND state != ?"
            " ORDER BY created_at, rowid",
            (session_id, SessionState.CLOSED),
        )
        return [_session(row) for row in rows]

    async def issue_chats(self, repo: str) -> dict[int, str]:
        """The newest chat of the repo started from each issue, by issue number; closed
        and archived chats do not count (B101).
        """
        rows = await self._db.fetch_all(
            "SELECT id, json_extract(issue, '$.number') AS number FROM sessions"
            " WHERE repo = ? AND issue IS NOT NULL AND archived_at IS NULL AND state != ?"
            " ORDER BY created_at, rowid",
            (repo, SessionState.CLOSED.value),
        )
        return {row["number"]: row["id"] for row in rows}

    async def started_by(self, pixie_id: str) -> list[Session]:
        """Every chat the pixie started with its tools, oldest first (B41)."""
        rows = await self._db.fetch_all(
            "SELECT * FROM sessions WHERE started_by_pixie = ? ORDER BY created_at, rowid",
            (pixie_id,),
        )
        return [_session(row) for row in rows]

    async def started_by_client(self, kind: str) -> list[Session]:
        """Every chat the outside client started, oldest first (B151)."""
        rows = await self._db.fetch_all(
            "SELECT * FROM sessions WHERE started_by_client = ? ORDER BY created_at, rowid",
            (kind,),
        )
        return [_session(row) for row in rows]

    async def batch_members(self, pixie_id: str) -> list[Session]:
        """The pixie's started chats whose report has not gone back to it yet, oldest first."""
        rows = await self._db.fetch_all(
            "SELECT * FROM sessions WHERE started_by_pixie = ? AND pixie_batch IS NOT NULL"
            " ORDER BY created_at, rowid",
            (pixie_id,),
        )
        return [_session(row) for row in rows]

    async def batch_pixies(self) -> list[str]:
        """The pixies with started chats whose report has not gone back yet."""
        rows = await self._db.fetch_all(
            "SELECT DISTINCT started_by_pixie FROM sessions"
            " WHERE pixie_batch IS NOT NULL AND started_by_pixie IS NOT NULL"
            " ORDER BY started_by_pixie"
        )
        return [row["started_by_pixie"] for row in rows]

    async def started_by_chat(self, session_id: str) -> list[Session]:
        """Every chat the chat started with its start_chat tool, oldest first (B177.8.1)."""
        rows = await self._db.fetch_all(
            "SELECT * FROM sessions WHERE started_by_session = ? ORDER BY created_at, rowid",
            (session_id,),
        )
        return [_session(row) for row in rows]

    async def reports_for(self, session_id: str) -> list[Session]:
        """The chats the chat started whose report has not gone back to it yet."""
        rows = await self._db.fetch_all(
            "SELECT * FROM sessions WHERE started_by_session = ? AND pixie_batch IS NOT NULL"
            " ORDER BY created_at, rowid",
            (session_id,),
        )
        return [_session(row) for row in rows]

    async def report_chats(self) -> list[str]:
        """The chats with started chats whose report has not gone back yet."""
        rows = await self._db.fetch_all(
            "SELECT DISTINCT started_by_session FROM sessions"
            " WHERE pixie_batch IS NOT NULL AND started_by_session IS NOT NULL"
            " ORDER BY started_by_session"
        )
        return [row["started_by_session"] for row in rows]

    async def await_report(self, session_id: str, batch: str) -> None:
        """A chat another chat started owes it a report again, as after a new message."""
        await self._db.execute(
            "UPDATE sessions SET pixie_batch = ? WHERE id = ?", (batch, session_id)
        )

    async def clear_batch(self, session_ids: list[str]) -> None:
        """Their report went back: they leave their batch, without moving in the lists."""
        for session_id in session_ids:
            await self._db.execute(
                "UPDATE sessions SET pixie_batch = NULL WHERE id = ?", (session_id,)
            )

    async def delete(self, session_id: str) -> None:
        """Delete the session with everything stored for it: approvals, attachments, events,
        queued messages, earlier engine session ids and its command list.
        """
        async with self._db.transaction() as tx:
            for table in (
                *("approvals", "attachments", "checkpoints", "file_snapshots", "events"),
                *("queued_messages", "earlier_provider_sessions", "shared_file_claims"),
            ):
                await tx.execute(f"DELETE FROM {table} WHERE session_id = ?", (session_id,))  # noqa: S608
            # Its uncommitted edits in a shared folder are still someone's (B177.3.1).
            await tx.execute(
                "UPDATE turn_file_changes SET session_id = NULL WHERE session_id = ?",
                (session_id,),
            )
            await tx.execute(
                "DELETE FROM command_catalogs WHERE scope = 'session' AND key = ?", (session_id,)
            )
            await tx.execute("DELETE FROM sessions WHERE id = ?", (session_id,))

    async def save_checkpoint(self, session_id: str, event_id: int, checkpoint_id: str) -> None:
        """The engine's id for the user message of event `event_id` (IMP-02)."""
        await self._db.execute(
            "INSERT OR REPLACE INTO checkpoints (event_id, session_id, checkpoint_id)"
            " VALUES (?, ?, ?)",
            (event_id, session_id, checkpoint_id),
        )

    async def checkpoint(self, session_id: str, event_id: int) -> str | None:
        """The checkpoint of the session's user message event `event_id`, if the engine
        reported one.
        """
        row = await self._db.fetch_one(
            "SELECT checkpoint_id FROM checkpoints WHERE session_id = ? AND event_id = ?",
            (session_id, event_id),
        )
        return None if row is None else row["checkpoint_id"]

    async def save_snapshot(
        self,
        session_id: str,
        event_id: int,
        commit: str,
        folder: Path,
        paths: Collection[str] | None = None,
    ) -> None:
        """The git snapshot of the files before the user message of event `event_id`, and
        the paths the chat changed after it when they are known (a fork's copy).
        """
        await self._db.execute(
            "INSERT OR REPLACE INTO file_snapshots"
            " (event_id, session_id, commit_sha, folder, paths, after_change_id)"
            " VALUES (?, ?, ?, ?, ?, COALESCE((SELECT MAX(id) FROM turn_file_changes), 0))",
            (event_id, session_id, commit, str(folder), _paths_json(paths)),
        )

    async def add_snapshot_paths(
        self, session_id: str, event_id: int, paths: Collection[str], *, first: bool
    ) -> None:
        """Add `paths` to what the chat changed after the snapshot of event `event_id`.
        Only the turn the snapshot began records `first`; later work adds to a known list,
        never to an unknown one (B159 R10).
        """
        row = await self._db.fetch_one(
            "SELECT paths FROM file_snapshots WHERE session_id = ? AND event_id = ?",
            (session_id, event_id),
        )
        if row is None or (row["paths"] is None and not first):
            return
        known = _paths_from(row["paths"]) or set[str]()
        await self._db.execute(
            "UPDATE file_snapshots SET paths = ? WHERE session_id = ? AND event_id = ?",
            (_paths_json(known | set(paths)), session_id, event_id),
        )

    async def forget_snapshot_paths(self, session_id: str, event_id: int) -> None:
        """A turn after the snapshot of event `event_id` could not be measured: its paths
        become unknown, so an undo restores the whole folder (B159 R10).
        """
        await self._db.execute(
            "UPDATE file_snapshots SET paths = NULL WHERE session_id = ? AND event_id = ?",
            (session_id, event_id),
        )

    async def snapshot_paths(self, session_id: str, event_id: int) -> set[str] | None:
        """The paths the chat changed after the snapshot of event `event_id` and every
        later one; None when one of them is not known.
        """
        rows = await self._db.fetch_all(
            "SELECT paths FROM file_snapshots WHERE session_id = ? AND event_id >= ?",
            (session_id, event_id),
        )
        found: set[str] = set()
        for row in rows:
            paths = _paths_from(row["paths"])
            if paths is None:
                return None
            found |= paths
        return found

    async def changed_paths(self, session_id: str, folder: Path) -> set[str] | None:
        """Every path the chat's turns changed in `folder`, by its checkpoints there (B160);
        None when it has none there or one of them is not known. The checkpoint of a turn
        still running counts once its turn has ended. A chat rewound to before its first
        message changed nothing (B177.9), not the whole folder.
        """
        rows = await self._db.fetch_all(
            "SELECT paths, turn_mark FROM file_snapshots WHERE session_id = ? AND folder = ?",
            (session_id, str(folder)),
        )
        if not rows:
            asked = await self._db.fetch_one(
                "SELECT 1 FROM events WHERE session_id = ? AND type = ? LIMIT 1",
                (session_id, SESSION_USER_MESSAGE),
            )
            return set() if asked is None else None
        found: set[str] = set()
        for row in rows:
            paths = _paths_from(row["paths"])
            if paths is not None:
                found |= paths
            elif (
                row["turn_mark"] is None or not TurnMark.model_validate_json(row["turn_mark"]).first
            ):
                return None
        return found

    async def snapshot_paths_of(self, session_id: str, event_id: int) -> set[str] | None:
        """The paths recorded for the snapshot of event `event_id` alone (a fork's copy)."""
        row = await self._db.fetch_one(
            "SELECT paths FROM file_snapshots WHERE session_id = ? AND event_id = ?",
            (session_id, event_id),
        )
        return None if row is None else _paths_from(row["paths"])

    async def set_turn_mark(self, session_id: str, mark: TurnMark) -> None:
        """Keep `mark` on its checkpoint, as the session's one running turn's (B159 R10)."""
        async with self._db.transaction() as tx:
            await tx.execute(
                "UPDATE file_snapshots SET turn_mark = NULL WHERE session_id = ?", (session_id,)
            )
            await tx.execute(
                "UPDATE file_snapshots SET turn_mark = ? WHERE session_id = ? AND event_id = ?",
                (mark.model_dump_json(), session_id, mark.event_id),
            )

    async def take_turn_mark(self, session_id: str) -> TurnMark | None:
        """The session's running turn's mark, which is cleared."""
        row = await self._db.fetch_one(
            "SELECT turn_mark FROM file_snapshots WHERE session_id = ? AND turn_mark IS NOT NULL",
            (session_id,),
        )
        if row is None:
            return None
        await self._db.execute(
            "UPDATE file_snapshots SET turn_mark = NULL WHERE session_id = ?", (session_id,)
        )
        return TurnMark.model_validate_json(row["turn_mark"])

    async def has_turn_mark(self, session_id: str) -> bool:
        row = await self._db.fetch_one(
            "SELECT 1 FROM file_snapshots WHERE session_id = ? AND turn_mark IS NOT NULL",
            (session_id,),
        )
        return row is not None

    async def sessions_with_turn_marks(self) -> list[str]:
        """The sessions whose turn a previous process left without its paths recorded."""
        rows = await self._db.fetch_all(
            "SELECT DISTINCT session_id FROM file_snapshots WHERE turn_mark IS NOT NULL"
        )
        return [row["session_id"] for row in rows]

    async def latest_snapshot(self, session_id: str) -> int | None:
        """The event of the session's latest file snapshot."""
        row = await self._db.fetch_one(
            "SELECT MAX(event_id) AS event_id FROM file_snapshots WHERE session_id = ?",
            (session_id,),
        )
        return None if row is None else row["event_id"]

    async def snapshot(self, session_id: str, event_id: int) -> tuple[str, Path] | None:
        """The snapshot commit before the session's user message `event_id`, and the folder
        it was taken in; None when there is none.
        """
        row = await self._db.fetch_one(
            "SELECT commit_sha, folder FROM file_snapshots WHERE session_id = ? AND event_id = ?",
            (session_id, event_id),
        )
        return None if row is None else (row["commit_sha"], Path(row["folder"]))

    async def add_turn_file_changes(self, changes: Collection[TurnFileChange]) -> None:
        """Record each file changed during a turn in an in-place folder (B177.3)."""
        if not changes:
            return
        async with self._db.transaction() as tx:
            for change in changes:
                await tx.execute(
                    "INSERT INTO turn_file_changes"
                    " (session_id, event_id, folder, path, started_at, ended_at,"
                    " before_oid, after_oid, head_commit, reported)"
                    " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    (
                        change.session_id,
                        change.event_id,
                        str(change.folder),
                        change.path,
                        change.started_at,
                        change.ended_at,
                        change.before_oid,
                        change.after_oid,
                        change.head_commit,
                        int(change.reported),
                    ),
                )

    async def turn_file_changes_in(
        self, folder: Path, paths: Collection[str] | None = None
    ) -> list[TurnFileChange]:
        """Recorded turn file changes in `folder`, optionally limited to `paths` (B177.3)."""
        if paths is not None:
            unique = sorted(set(paths))
            if not unique:
                return []
            placeholders = ", ".join("?" for _ in unique)
            rows = await self._db.fetch_all(
                f"SELECT {_CHANGE_COLUMNS} FROM turn_file_changes"  # noqa: S608
                f" WHERE folder = ? AND path IN ({placeholders}) ORDER BY id",
                (str(folder), *unique),
            )
        else:
            rows = await self._db.fetch_all(
                f"SELECT {_CHANGE_COLUMNS} FROM turn_file_changes"  # noqa: S608
                " WHERE folder = ? ORDER BY id",
                (str(folder),),
            )
        return [
            TurnFileChange(
                id=row["id"],
                session_id=row["session_id"],
                event_id=row["event_id"],
                folder=Path(row["folder"]),
                path=row["path"],
                started_at=row["started_at"],
                ended_at=row["ended_at"],
                before_oid=row["before_oid"],
                after_oid=row["after_oid"],
                head_commit=row["head_commit"],
                reported=bool(row["reported"]),
                landed=bool(row["landed"]),
            )
            for row in rows
        ]

    async def running_turn_marks_in(
        self, folder: Path, *, exclude_session: str | None = None
    ) -> list[tuple[str, TurnMark]]:
        """Open turn marks in `folder`, excluding `exclude_session` when given (B177.3)."""
        if exclude_session is None:
            rows = await self._db.fetch_all(
                "SELECT session_id, turn_mark FROM file_snapshots"
                " WHERE folder = ? AND turn_mark IS NOT NULL",
                (str(folder),),
            )
        else:
            rows = await self._db.fetch_all(
                "SELECT session_id, turn_mark FROM file_snapshots"
                " WHERE folder = ? AND session_id != ? AND turn_mark IS NOT NULL",
                (str(folder), exclude_session),
            )
        return [(row["session_id"], TurnMark.model_validate_json(row["turn_mark"])) for row in rows]

    async def open_session_titles(self, session_ids: Collection[str]) -> dict[str, str]:
        """Titles of the sessions among `session_ids` that are neither closed nor archived
        (B177.3, B177.3.1): only those can take a shared file.
        """
        unique = sorted(set(session_ids))
        if not unique:
            return {}
        placeholders = ", ".join("?" for _ in unique)
        rows = await self._db.fetch_all(
            f"SELECT id, title FROM sessions"  # noqa: S608
            f" WHERE state != ? AND archived_at IS NULL AND id IN ({placeholders})",
            (SessionState.CLOSED.value, *unique),
        )
        return {row["id"]: row["title"] for row in rows}

    async def snapshot_after_change_id(self, session_id: str, event_id: int) -> int | None:
        """High-water `turn_file_changes.id` at the time snapshot `(session_id, event_id)`
        was recorded (B177.3). None when no snapshot exists for that message.
        """
        row = await self._db.fetch_one(
            "SELECT after_change_id FROM file_snapshots WHERE session_id = ? AND event_id = ?",
            (session_id, event_id),
        )
        return None if row is None else int(row["after_change_id"])

    async def drop_turn_file_changes_from(
        self, session_id: str, event_id: int, paths: Collection[str] | None = None
    ) -> None:
        """Forget turn file changes from `event_id` onward after restoring code (B177.3)."""
        if paths is None:
            await self._db.execute(
                "DELETE FROM turn_file_changes WHERE session_id = ? AND event_id >= ?",
                (session_id, event_id),
            )
            return
        unique = sorted(set(paths))
        if not unique:
            return
        placeholders = ", ".join("?" for _ in unique)
        await self._db.execute(
            f"DELETE FROM turn_file_changes"  # noqa: S608
            f" WHERE session_id = ? AND event_id >= ? AND path IN ({placeholders})",
            (session_id, event_id, *unique),
        )

    async def settle_turn_file_changes(self, folder: Path, landed: Collection[int]) -> None:
        """Mark the changes `landed` committed, then forget the committed ones no longer
        needed: all but each chat's newest per path, which says its work there landed, and
        every one of a chat that is gone (B177.3.1).
        """
        unique = sorted(set(landed))
        async with self._db.transaction() as tx:
            if unique:
                placeholders = ", ".join("?" for _ in unique)
                await tx.execute(
                    f"UPDATE turn_file_changes SET landed = 1 WHERE id IN ({placeholders})",  # noqa: S608
                    tuple(unique),
                )
            await tx.execute(
                "DELETE FROM turn_file_changes WHERE folder = ? AND landed = 1 AND ("
                " session_id IS NULL OR id < (SELECT MAX(newer.id) FROM turn_file_changes AS"
                " newer WHERE newer.folder = turn_file_changes.folder AND newer.path ="
                " turn_file_changes.path AND newer.session_id = turn_file_changes.session_id))",
                (str(folder),),
            )

    async def leave_shared_files(self, session_id: str) -> None:
        """The chat was closed for good: its recorded file changes stay with no chat, so
        its uncommitted edits still count as someone's, and its picks go (B177.3.1).
        """
        async with self._db.transaction() as tx:
            await tx.execute(
                "UPDATE turn_file_changes SET session_id = NULL WHERE session_id = ?",
                (session_id,),
            )
            await tx.execute("DELETE FROM shared_file_claims WHERE session_id = ?", (session_id,))

    async def reported_edits(self, session_id: str, after_event: int) -> list[str]:
        """The files the chat's engine reported editing after event `after_event`, as its
        edit and write tools name them (B177.3.1). Every engine's file tools are named as
        Claude Code's, so this is the same for all of them.
        """
        names = ", ".join("?" for _ in FILE_EDIT_TOOLS)
        rows = await self._db.fetch_all(
            "SELECT COALESCE(json_extract(block.value, '$.input.file_path'),"  # noqa: S608
            " json_extract(block.value, '$.input.notebook_path')) AS path"
            " FROM events, json_each(events.payload, '$.blocks') AS block"
            " WHERE events.session_id = ? AND events.id > ? AND events.type = ?"
            " AND json_extract(block.value, '$.type') = 'tool_use'"
            f" AND json_extract(block.value, '$.name') IN ({names})",
            (session_id, after_event, SESSION_MESSAGE, *sorted(FILE_EDIT_TOOLS)),
        )
        return [row["path"] for row in rows if isinstance(row["path"], str) and row["path"]]

    async def latest_event_id(self, session_id: str) -> int:
        """The id of the chat's newest stored event, 0 when it has none."""
        row = await self._db.fetch_one(
            "SELECT COALESCE(MAX(id), 0) AS id FROM events WHERE session_id = ?", (session_id,)
        )
        return 0 if row is None else int(row["id"])

    async def shared_file_claims_in(self, folder: Path) -> dict[str, SharedFileClaim]:
        """Saved per-file chat ownership choices in `folder` (B177.3)."""
        rows = await self._db.fetch_all(
            "SELECT folder, path, session_id, content_oid, head_commit, claimed_at"
            " FROM shared_file_claims WHERE folder = ?",
            (str(folder),),
        )
        return {
            row["path"]: SharedFileClaim(
                folder=Path(row["folder"]),
                path=row["path"],
                session_id=row["session_id"],
                content_oid=row["content_oid"],
                head_commit=row["head_commit"],
                claimed_at=row["claimed_at"],
            )
            for row in rows
        }

    async def set_shared_file_claim(
        self,
        folder: Path,
        path: str,
        session_id: str,
        content_oid: str,
        head_commit: str,
    ) -> None:
        """Record that `session_id` takes the shared file `path` in `folder` (B177.3)."""
        await self._db.execute(
            "INSERT OR REPLACE INTO shared_file_claims"
            " (folder, path, session_id, content_oid, head_commit, claimed_at)"
            " VALUES (?, ?, ?, ?, ?, ?)",
            (str(folder), path, session_id, content_oid, head_commit, self.now()),
        )

    async def clear_shared_file_claims(self, folder: Path, paths: Collection[str]) -> None:
        """Remove saved shared-file ownership choices for `paths` in `folder` (B177.3)."""
        unique = sorted(set(paths))
        if not unique:
            return
        placeholders = ", ".join("?" for _ in unique)
        await self._db.execute(
            f"DELETE FROM shared_file_claims WHERE folder = ? AND path IN ({placeholders})",  # noqa: S608
            (str(folder), *unique),
        )

    async def drop_events(self, session_id: str, first: int, last: int) -> None:
        """Forget the session's events `first` to `last`, with their checkpoints and search
        entries (a rewound conversation, B59).
        """
        async with self._db.transaction() as tx:
            for table in ("checkpoints", "file_snapshots", "turn_file_changes", "search_index"):
                await tx.execute(
                    f"DELETE FROM {table} WHERE session_id = ? AND event_id BETWEEN ? AND ?",  # noqa: S608
                    (session_id, first, last),
                )
            await tx.execute(
                "DELETE FROM events WHERE session_id = ? AND id BETWEEN ? AND ?",
                (session_id, first, last),
            )

    async def interrupt_in_flight(self) -> list[str]:
        """After a restart, turns that were in progress can only be resumed."""
        placeholders = ", ".join("?" for _ in IN_FLIGHT)
        rows = await self._db.fetch_all(
            f"UPDATE sessions SET state = ?, updated_at = ? WHERE state IN ({placeholders})"  # noqa: S608
            " RETURNING id",
            (SessionState.INTERRUPTED, self._clock.now().isoformat(), *IN_FLIGHT),
        )
        return [row["id"] for row in rows]

    async def last_event_at(self, session_id: str) -> datetime | None:
        """When the session's latest stored event happened: where a hard kill cut it off."""
        row = await self._db.fetch_one(
            "SELECT MAX(ts) AS ts FROM events WHERE session_id = ?", (session_id,)
        )
        return None if row is None or row["ts"] is None else datetime.fromisoformat(row["ts"])

    async def restart_resumes(self, session_id: str) -> int:
        """How many times in a row the chat carried on by itself after a restart: the
        messages Nest sent for it since its last turn ended normally or the user wrote
        (B177.1).
        """
        row = await self._db.fetch_one(
            "SELECT COUNT(*) AS n FROM events WHERE session_id = ? AND type = ?"
            " AND json_extract(payload, '$.origin') = 'restart_resume'"
            " AND id > (SELECT COALESCE(MAX(id), 0) FROM events WHERE session_id = ? AND"
            " ((type = ? AND json_extract(payload, '$.state') = 'idle')"
            " OR (type = ? AND json_extract(payload, '$.origin') IS NULL)))",
            (
                session_id,
                SESSION_USER_MESSAGE,
                session_id,
                SESSION_STATE,
                SESSION_USER_MESSAGE,
            ),
        )
        return 0 if row is None else int(row["n"])


def _at(target: Path, paths: list[str]) -> list[bool]:
    return [Path(path).resolve() == target for path in paths]


def _column(value: object) -> object:
    if isinstance(value, Path):
        return str(value)
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, list | dict):
        return json.dumps(value)
    if isinstance(value, BaseModel):
        return value.model_dump_json()
    return value


_CHANGE_COLUMNS = (
    "id, session_id, event_id, folder, path, started_at, ended_at, before_oid, after_oid,"
    " head_commit, reported, landed"
)

_JSON_COLUMNS = (
    "context",
    "pr",
    "stuck",
    "limit_pause",
    "issue",
    "started_by_trigger",
    "review",
    "merge_when_ready",
    "stack",
    "pr_guide",
    "pending_worktree",
    "autopilot",
)


def _session(row: sqlite3.Row) -> Session:
    data = dict(row)
    data["allowed_tools"] = json.loads(data["allowed_tools"])
    data["computer_targets"] = json.loads(data["computer_targets"])
    data["earlier_worktrees"] = json.loads(data["earlier_worktrees"])
    for column in _JSON_COLUMNS:
        data[column] = None if data[column] is None else json.loads(data[column])
    return Session.model_validate(data)


def _paths_json(paths: Collection[str] | None) -> str | None:
    return None if paths is None else json.dumps(sorted(paths))


def _paths_from(value: str | None) -> set[str] | None:
    return None if value is None else set(json.loads(value))
