"""Background review diffs, capped and coalesced (B177.8.3).

Each diff forks several `git` processes, and many chats ending their turns at once used
to start them all together. At most `LIMIT` run at a time. A request for work (a folder
and the paths it covers) that is already waiting for its turn shares that run; one that
arrives while the work's diff is running waits for the next run, never sharing a run
that started before it, so every result is at least as new as its request. An urgent
diff, one a message waits on, skips the cap but still follows the same work's runs.
"""

import asyncio
from collections.abc import Awaitable, Callable, Hashable
from dataclasses import dataclass, field
from typing import cast

LIMIT = 3


@dataclass
class _Work:
    # Taken while the work's diff runs, so its runs follow one another.
    running: asyncio.Lock = field(default_factory=asyncio.Lock)
    # The next run, shared by every request made before it starts.
    queued: asyncio.Future[object] | None = None
    users: int = 0


class DiffQueue:
    def __init__(self, limit: int = LIMIT) -> None:
        self._slots = asyncio.Semaphore(limit)
        self._work: dict[Hashable, _Work] = {}

    async def run[T](
        self, key: Hashable, diff: Callable[[], Awaitable[T]], *, urgent: bool = False
    ) -> T:
        work = self._work.setdefault(key, _Work())
        work.users += 1
        try:
            while True:
                queued = work.queued
                if queued is None:
                    return await self._lead(work, diff, urgent=urgent)
                await asyncio.wait([queued])
                if not queued.cancelled():
                    return cast(T, queued.result())
                # The run's owner was cancelled before it started: queue another.
        finally:
            work.users -= 1
            if work.users == 0:
                del self._work[key]

    async def _lead[T](self, work: _Work, diff: Callable[[], Awaitable[T]], *, urgent: bool) -> T:
        result: asyncio.Future[object] = asyncio.get_running_loop().create_future()
        # A failure nobody else waited for is still the leader's to raise, not a warning.
        result.add_done_callback(lambda f: f.cancelled() or f.exception())
        work.queued = result
        try:
            async with work.running:
                if work.queued is result:
                    work.queued = None
                if urgent:
                    value = await diff()
                else:
                    async with self._slots:
                        value = await diff()
        except BaseException as error:
            if work.queued is result:
                work.queued = None
            if isinstance(error, asyncio.CancelledError) or not isinstance(error, Exception):
                result.cancel()
            else:
                result.set_exception(error)
            raise
        result.set_result(value)
        return value
