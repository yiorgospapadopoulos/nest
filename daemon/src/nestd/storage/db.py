"""Async SQLite access: serialized writes and explicit transactions on one connection,
plain SELECTs on a second, read-only one, so reads never wait behind a write (B177.0.2).
"""

import asyncio
import sqlite3
from collections.abc import AsyncGenerator, Sequence
from contextlib import asynccontextmanager
from importlib.resources.abc import Traversable
from pathlib import Path
from typing import Self

import aiosqlite

from nestd.storage.errors import DatabaseError
from nestd.storage.migrations import PACKAGED, Migration, load_migrations

type Params = Sequence[object]

# Applied to both connections. WAL with synchronous NORMAL stays consistent after a crash;
# only the last commits before a power loss can be lost.
_PRAGMAS = (
    "PRAGMA busy_timeout = 5000",
    "PRAGMA temp_store = MEMORY",
    "PRAGMA cache_size = -16000",
)
_WRITER_PRAGMAS = ("PRAGMA synchronous = NORMAL",)


class Transaction:
    def __init__(self, conn: aiosqlite.Connection) -> None:
        self._conn = conn

    async def execute(self, sql: str, params: Params = ()) -> int:
        """Run a statement and return the number of affected rows."""
        async with self._conn.execute(sql, params) as cursor:
            return cursor.rowcount

    async def fetch_all(self, sql: str, params: Params = ()) -> list[sqlite3.Row]:
        async with self._conn.execute(sql, params) as cursor:
            return list(await cursor.fetchall())

    async def fetch_one(self, sql: str, params: Params = ()) -> sqlite3.Row | None:
        async with self._conn.execute(sql, params) as cursor:
            return await cursor.fetchone()


class Database:
    def __init__(self, conn: aiosqlite.Connection, reader: aiosqlite.Connection) -> None:
        self._conn = conn
        self._reader = reader
        # Every statement on the write connection goes through this lock so one
        # coroutine's transaction is never committed or rolled back by another coroutine
        # sharing it.
        self._lock = asyncio.Lock()

    @classmethod
    async def open(cls, path: Path, migrations_dir: Traversable = PACKAGED) -> Self:
        migrations = load_migrations(migrations_dir)
        conn = await aiosqlite.connect(path)
        conn.row_factory = sqlite3.Row
        try:
            await conn.execute("PRAGMA journal_mode = WAL")
            await conn.execute("PRAGMA foreign_keys = ON")
            for pragma in (*_PRAGMAS, *_WRITER_PRAGMAS):
                await conn.execute(pragma)
            await _migrate(conn, migrations)
            reader = await _open_reader(path)
        except BaseException:
            await conn.close()
            raise
        return cls(conn, reader)

    async def close(self) -> None:
        await self._reader.close()
        await self._conn.close()

    @asynccontextmanager
    async def transaction(self) -> AsyncGenerator[Transaction]:
        async with self._lock:
            try:
                yield Transaction(self._conn)
            except BaseException:
                await self._conn.rollback()
                raise
            await self._conn.commit()

    async def execute(self, sql: str, params: Params = ()) -> int:
        async with self.transaction() as tx:
            return await tx.execute(sql, params)

    async def fetch_all(self, sql: str, params: Params = ()) -> list[sqlite3.Row]:
        if _is_query(sql):
            return await self._read(sql, params)
        async with self.transaction() as tx:
            return await tx.fetch_all(sql, params)

    async def fetch_one(self, sql: str, params: Params = ()) -> sqlite3.Row | None:
        if _is_query(sql):
            return next(iter(await self._read(sql, params)), None)
        async with self.transaction() as tx:
            return await tx.fetch_one(sql, params)

    async def _read(self, sql: str, params: Params) -> list[sqlite3.Row]:
        """Run a SELECT on the read connection from start to end in one step. Statements open
        at the same time on one connection share the oldest one's snapshot, so a read would
        miss writes committed just before it.
        """
        return list(await self._reader.execute_fetchall(sql, params))

    async def optimize(self) -> None:
        """Let SQLite refresh the statistics its query planner uses, where they are stale."""
        await self.execute("PRAGMA optimize")


def _is_query(sql: str) -> bool:
    """A plain SELECT, which the read-only connection can serve. Anything else, such as an
    `UPDATE ... RETURNING` or a `WITH` that may write, stays on the write connection."""
    return sql.lstrip(" \t\n(").upper().startswith("SELECT")


async def _open_reader(path: Path) -> aiosqlite.Connection:
    address = (await asyncio.to_thread(path.resolve)).as_uri()
    reader = await aiosqlite.connect(f"{address}?mode=ro", uri=True)
    reader.row_factory = sqlite3.Row
    try:
        for pragma in _PRAGMAS:
            await reader.execute(pragma)
    except BaseException:
        await reader.close()
        raise
    return reader


async def _migrate(conn: aiosqlite.Connection, migrations: list[Migration]) -> None:
    rows = list(await conn.execute_fetchall("PRAGMA user_version"))
    current: int = rows[0][0]
    if current > len(migrations):
        msg = f"database schema version {current} is newer than supported {len(migrations)}"
        raise DatabaseError(msg)
    for migration in migrations[current:]:
        script = f"BEGIN;\n{migration.sql}\nPRAGMA user_version = {migration.version};\nCOMMIT;"
        try:
            await conn.executescript(script)
        except BaseException:
            await conn.rollback()
            raise
