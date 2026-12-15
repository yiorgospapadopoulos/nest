"""Check the pending reviews of a project again whenever its branches move (B160), as when
the user commits a chat's work from a terminal: the review watcher hears of the work only
at a turn's end otherwise. A turn that changed a file another chat's review holds asks for
the same, so its own end never waits for the other chats' diffs.
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from contextlib import aclosing

from nestd.events import types
from nestd.events.bus import EventBus, SubscriptionOverflowError, only
from nestd.repos.service import RepoService

logger = logging.getLogger(__name__)


class ReviewRecheck:
    def __init__(
        self, *, bus: EventBus, repos: RepoService, recheck: Callable[[str], Awaitable[None]]
    ) -> None:
        self._bus = bus
        self._repos = repos
        self._recheck = recheck
        self._due: set[str] = set()
        self._wake = asyncio.Event()
        self._listener: asyncio.Task[None] | None = None
        self._worker: asyncio.Task[None] | None = None
        self._stopped = False

    async def start(self) -> None:
        self._listener = asyncio.create_task(self._listen())

    def ask(self, repo: str) -> None:
        """Check the project's pending reviews soon; asks while one waits are one check."""
        if self._stopped:
            return
        self._due.add(repo)
        self._wake.set()
        if self._worker is None:
            self._worker = asyncio.create_task(self._work())

    async def stop(self) -> None:
        self._stopped = True
        tasks = [task for task in (self._listener, self._worker) if task is not None]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        self._listener = self._worker = None

    async def _listen(self) -> None:
        while True:
            try:
                async with aclosing(
                    self._bus.subscribe(accepts=only(types.REPO_BRANCHES_CHANGED))
                ) as events:
                    async for event in events:
                        self.ask(str(event.payload["name"]))
            except SubscriptionOverflowError:
                for repo in self._repos.list_repos():
                    self.ask(repo.name)

    async def _work(self) -> None:
        """One project at a time; branches moving again meanwhile checks it once more."""
        while True:
            await self._wake.wait()
            self._wake.clear()
            while self._due:
                name = self._due.pop()
                try:
                    await self._recheck(name)
                except Exception:
                    logger.exception("checking the reviews of %s again failed", name)
