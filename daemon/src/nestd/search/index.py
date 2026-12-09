"""The search index: kept current from the stored events, queried with FTS5 (D035).

The indexer reads events after its cursor in small batches. Each batch's JSON is parsed
and its text pulled out in a worker thread, outside any transaction, and only the writes
run in a short transaction of their own (B177.8.3), so neither a long history nor a large
tool output holds the event loop or the database for long. Once the first pass is done,
each search first indexes whatever was stored since.
"""

import asyncio
import json
import logging
from collections.abc import Sequence
from contextlib import suppress
from datetime import datetime, timedelta

from pydantic import JsonValue

from nestd.claude_sessions.models import ClaudeChat
from nestd.events import types
from nestd.search.entries import entries
from nestd.search.models import SearchHit, SearchResults
from nestd.search.query import fts_query
from nestd.storage.db import Database, Transaction

logger = logging.getLogger(__name__)

BATCH = 50
INTERVAL = timedelta(seconds=5)
_SNIPPET_TOKENS = 12

type _ChatRow = tuple[str, str, str, str]  # kind, repo, title, ts
type _EventRow = tuple[int, str, str, str | None, str]  # id, type, ts, session_id, payload
type _Write = tuple[str, tuple[object, ...]]  # sql, params
# The kinds of the outside chats' title entries (B21, B113), kept apart from the sessions'.
_CHAT_KINDS = "('claude_chat', 'codex_chat')"

_SEARCH = f"""
SELECT search_index.session_id AS session_id, kind, event_id, search_index.ts AS ts,
    COALESCE(sessions.repo, search_index.repo) AS repo,
    COALESCE(sessions.title, search_index.text) AS title,
    snippet(search_index, 0, '[[', ']]', '…', {_SNIPPET_TOKENS}) AS snippet
FROM search_index LEFT JOIN sessions ON sessions.id = search_index.session_id
WHERE search_index MATCH ?
    AND (sessions.id IS NOT NULL OR kind IN {_CHAT_KINDS})
    AND (? IS NULL OR COALESCE(sessions.repo, search_index.repo) = ?)
ORDER BY bm25(search_index), search_index.ts DESC
LIMIT ?
"""  # noqa: S608 (constants only)
_CHAT_ROWS = (
    f"SELECT session_id, kind, repo, text, ts FROM search_index WHERE kind IN {_CHAT_KINDS}"  # noqa: S608 (constants only)
)


class SearchIndex:
    def __init__(self, db: Database, batch: int = BATCH, interval: timedelta = INTERVAL) -> None:
        self._db = db
        self._batch = batch
        self._interval = interval
        self._caught_up = False
        # The Claude Code and Codex chats in the index, loaded on first use.
        self._chats: dict[str, _ChatRow] | None = None
        self._task: asyncio.Task[None] | None = None
        self._rebuilds: set[asyncio.Task[None]] = set()

    async def start(self) -> None:
        self._task = asyncio.create_task(self._loop())

    async def stop(self) -> None:
        tasks = [*self._rebuilds, *([self._task] if self._task is not None else [])]
        self._task = None
        for task in tasks:
            task.cancel()
        for task in tasks:
            with suppress(asyncio.CancelledError):
                await task

    async def rebuild(self) -> None:
        """Clear the index and index every stored event again, in the background (D104).
        Outside chat titles come back with the next refresh of their list.
        """
        async with self._db.transaction() as tx:
            await tx.execute("DELETE FROM search_index")
            await tx.execute("UPDATE search_state SET cursor = 0")
        self._caught_up = False
        self._chats = None
        task = asyncio.create_task(self._rebuild())
        self._rebuilds.add(task)
        task.add_done_callback(self._rebuilds.discard)

    async def _rebuild(self) -> None:
        try:
            await self.catch_up()
        except Exception as error:
            # The indexing loop picks it up again.
            logger.warning("search rebuild failed (%s)", type(error).__name__)

    async def catch_up(self) -> None:
        """Index every event stored after the cursor, one batch per transaction. A batch
        whose cursor moved meanwhile (another catch-up, a rebuild) is read again, and the
        events dropped meanwhile (a rewind) are left out.
        """
        while True:
            state = await self._db.fetch_one("SELECT cursor FROM search_state")
            cursor: int = state["cursor"] if state is not None else 0
            rows: list[_EventRow] = [
                (row["id"], row["type"], row["ts"], row["session_id"], row["payload"])
                for row in await self._db.fetch_all(
                    "SELECT id, type, ts, session_id, payload FROM events WHERE id > ?"
                    " ORDER BY id LIMIT ?",
                    (cursor, self._batch),
                )
            ]
            writes = await asyncio.to_thread(_writes, rows)
            async with self._db.transaction() as tx:
                now = await tx.fetch_one("SELECT cursor FROM search_state")
                if (now["cursor"] if now is not None else 0) != cursor:
                    continue
                kept = await _still_stored(tx, rows)
                for event_id, statements in writes:
                    if event_id in kept:
                        for sql, params in statements:
                            await tx.execute(sql, params)
                if rows:
                    await tx.execute("UPDATE search_state SET cursor = ?", (rows[-1][0],))
            if len(rows) < self._batch:
                self._caught_up = True
                return
            # Let everything else run between batches.
            await asyncio.sleep(0)

    async def search(self, text: str, repo: str | None, limit: int) -> SearchResults:
        if self._caught_up:
            await self.catch_up()
        query = fts_query(text)
        if query is None:
            return SearchResults(hits=[], indexing=not self._caught_up)
        rows = await self._db.fetch_all(_SEARCH, (query, repo, repo, limit))
        hits = [
            SearchHit(
                session_id=row["session_id"],
                repo=row["repo"],
                title=row["title"],
                event_id=row["event_id"],
                ts=datetime.fromisoformat(row["ts"]),
                kind=row["kind"],
                snippet=" ".join(row["snippet"].split()),
            )
            for row in rows
        ]
        return SearchResults(hits=hits, indexing=not self._caught_up)

    async def sync_claude_chats(self, chats: list[ClaudeChat]) -> None:
        """Index the titles of the listed Claude Code and Codex chats, automated ones left
        out.
        """
        wanted = {
            chat.id: (
                f"{chat.engine}_chat",
                chat.repo,
                chat.title,
                chat.last_activity_at.isoformat(),
            )
            for chat in chats
            if not chat.automated
        }
        if self._chats is None:
            rows = await self._db.fetch_all(_CHAT_ROWS)
            self._chats = {
                row["session_id"]: (row["kind"], row["repo"], row["text"], row["ts"])
                for row in rows
            }
        known = self._chats
        if wanted == known:
            return
        async with self._db.transaction() as tx:
            for chat_id in known.keys() - wanted.keys():
                await _delete_chat(tx, chat_id)
            for chat_id, row in wanted.items():
                if known.get(chat_id) != row:
                    await _delete_chat(tx, chat_id)
                    await tx.execute(*_insert_row(row[2], row[0], chat_id, row[3], repo=row[1]))
        self._chats = wanted

    async def _loop(self) -> None:
        while True:
            try:
                await self.catch_up()
            except Exception as error:
                logger.warning("search indexing failed (%s)", type(error).__name__)
            await asyncio.sleep(self._interval.total_seconds())


def _writes(rows: Sequence[_EventRow]) -> list[tuple[int, list[_Write]]]:
    """Each event's index statements for a batch, worked out off the event loop."""
    return [(row[0], _index(row)) for row in rows]


async def _still_stored(tx: Transaction, rows: Sequence[_EventRow]) -> set[int]:
    if not rows:
        return set()
    found = await tx.fetch_all(
        "SELECT id FROM events WHERE id BETWEEN ? AND ?", (rows[0][0], rows[-1][0])
    )
    return {row["id"] for row in found}


def _index(row: _EventRow) -> list[_Write]:
    event_id, event_type, ts, session_id, raw = row
    if event_type == types.SESSION_DELETED:
        deleted = json.loads(raw).get("session_id")
        return [
            (
                f"DELETE FROM search_index WHERE session_id = ? AND kind NOT IN {_CHAT_KINDS}",  # noqa: S608 (constants only)
                (deleted,),
            )
        ]
    if session_id is None:
        return []
    payload: dict[str, JsonValue] = json.loads(raw)
    if event_type in (types.SESSION_CREATED, types.SESSION_UPDATED):
        return _index_title(event_type, payload, session_id, ts)
    return [
        _insert_row(entry.text, entry.kind, session_id, ts, event_id=event_id)
        for entry in entries(event_type, payload)
    ]


def _index_title(
    event_type: str, payload: dict[str, JsonValue], session_id: str, ts: str
) -> list[_Write]:
    changes = payload.get("changes")
    if event_type == types.SESSION_UPDATED and not (
        isinstance(changes, dict) and "title" in changes
    ):
        return []
    session = payload.get("session")
    title = session.get("title") if isinstance(session, dict) else None
    if not isinstance(title, str):
        return []
    return [
        (
            "DELETE FROM search_index WHERE session_id = ? AND kind = 'title'",
            (session_id,),
        ),
        _insert_row(title, "title", session_id, ts),
    ]


def _insert_row(
    text: str,
    kind: str,
    session_id: str,
    ts: str,
    *,
    event_id: int | None = None,
    repo: str | None = None,
) -> _Write:
    return (
        "INSERT INTO search_index (text, kind, session_id, repo, event_id, ts)"
        " VALUES (?, ?, ?, ?, ?, ?)",
        (text, kind, session_id, repo, event_id, ts),
    )


async def _delete_chat(tx: Transaction, chat_id: str) -> None:
    await tx.execute(
        f"DELETE FROM search_index WHERE session_id = ? AND kind IN {_CHAT_KINDS}",  # noqa: S608 (constants only)
        (chat_id,),
    )
