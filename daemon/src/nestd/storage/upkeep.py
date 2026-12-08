"""Keeps the database quick: once a day it lets SQLite refresh its planner statistics and
removes global events (those of no chat) older than the retention window (B177.0.2).

Chat events stay as long as their chat. A usage warning stays, as it records that a
window was already warned about.
"""

import asyncio
import logging
from contextlib import suppress
from datetime import timedelta

from nestd.clock import Clock
from nestd.events import types
from nestd.storage.db import Database

logger = logging.getLogger(__name__)

INTERVAL = timedelta(days=1)
KEEP_GLOBAL_EVENTS = timedelta(days=30)
# Deleted this many at a time, so a big first sweep never holds the write lock for long.
DELETE_BATCH = 5000
# The usage warnings stay: they say which windows were already warned about.
_KEPT_TYPE = types.USAGE_WARNING
_DELETE_OLD = (
    "DELETE FROM events WHERE id IN (SELECT id FROM events WHERE session_id IS NULL"
    " AND ts < ? AND type != ? LIMIT ?)"
)


class DatabaseUpkeep:
    def __init__(
        self,
        db: Database,
        clock: Clock,
        *,
        interval: timedelta = INTERVAL,
        keep: timedelta = KEEP_GLOBAL_EVENTS,
        batch: int = DELETE_BATCH,
    ) -> None:
        self._db = db
        self._clock = clock
        self._interval = interval
        self._keep = keep
        self._batch = batch
        self._task: asyncio.Task[None] | None = None

    async def start(self) -> None:
        self._task = asyncio.create_task(self._loop())

    async def stop(self) -> None:
        task, self._task = self._task, None
        if task is not None:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task

    async def run_once(self) -> int:
        """Sweep old global events, then optimize; returns how many events were removed."""
        cutoff = (self._clock.now() - self._keep).isoformat()
        removed = 0
        while True:
            count = await self._db.execute(_DELETE_OLD, (cutoff, _KEPT_TYPE, self._batch))
            removed += count
            if count < self._batch:
                break
        await self._db.optimize()
        return removed

    async def _loop(self) -> None:
        while True:
            try:
                await self.run_once()
            except Exception as error:
                logger.warning("database upkeep failed (%s)", type(error).__name__)
            await asyncio.sleep(self._interval.total_seconds())
