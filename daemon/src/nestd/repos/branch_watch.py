"""Announce a git project's branch map changing (B96), whoever changed it: a worktree
added or removed by Nest, Claude Code or a terminal, the project folder switched to
another branch, a branch made, moved or deleted, or a fetch.

Every few seconds each git project's `git worktree list` (which names the project
folder's branch) and its branch refs are compared with the last scan's. The first scan of
a project only records it.

Git runs only when the git folder's metadata moved (B177.8.3): the `HEAD` files, the
loose and packed refs and the linked worktrees' records are stat'ed first, so an idle
project costs no `git` process at all.
"""

import asyncio
import logging
import os
from contextlib import suppress
from datetime import timedelta
from pathlib import Path

from nestd.events import types
from nestd.events.bus import EventBus
from nestd.gitops.hardened import run_hardened_git
from nestd.gitops.runner import GitError
from nestd.repos.service import BRANCH_REF, REMOTE_REF, RepoService

logger = logging.getLogger(__name__)

POLL_INTERVAL = timedelta(seconds=2)

type Fingerprint = tuple[tuple[str, int, int, int], ...]


class BranchWatch:
    def __init__(
        self, *, repos: RepoService, bus: EventBus, interval: timedelta = POLL_INTERVAL
    ) -> None:
        self._repos = repos
        self._bus = bus
        self._interval = interval
        self._signatures: dict[str, str] = {}
        self._fingerprints: dict[str, Fingerprint] = {}
        self._task: asyncio.Task[None] | None = None

    async def scan(self) -> None:
        """Announce each git project whose signature changed since the last scan. One that
        git cannot read keeps its last signature and does not hold up the others.
        """
        signatures: dict[str, str] = {}
        fingerprints: dict[str, Fingerprint] = {}
        for repo in self._repos.list_repos():
            if not repo.git:
                continue
            # Taken before git runs, so a change made while it runs shows next time.
            fingerprint = await asyncio.to_thread(_fingerprint, repo.path)
            known_signature = self._signatures.get(repo.name)
            if (
                fingerprint is not None
                and known_signature is not None
                and self._fingerprints.get(repo.name) == fingerprint
            ):
                signatures[repo.name] = known_signature
                fingerprints[repo.name] = fingerprint
                continue
            try:
                signatures[repo.name] = await _signature(repo.path)
            except GitError as error:
                logger.debug("reading the worktrees of %s failed (%s)", repo.name, error)
                if known_signature is not None:
                    signatures[repo.name] = known_signature
                continue
            if fingerprint is not None:
                fingerprints[repo.name] = fingerprint
            known = self._signatures.get(repo.name)
            if known is not None and known != signatures[repo.name]:
                await self._bus.publish_ephemeral(types.REPO_BRANCHES_CHANGED, {"name": repo.name})
        self._signatures = signatures
        self._fingerprints = fingerprints

    async def start(self) -> None:
        self._task = asyncio.create_task(self._poll())

    async def stop(self) -> None:
        task, self._task = self._task, None
        if task is not None:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task

    async def _poll(self) -> None:
        while True:
            try:
                await self.scan()
            except Exception:
                logger.exception("watching the branches of the projects failed")
            await asyncio.sleep(self._interval.total_seconds())


async def _signature(path: Path) -> str:
    checkouts = await run_hardened_git(["worktree", "list", "--porcelain", "-z"], path)
    refs = await run_hardened_git(
        ["for-each-ref", "--format=%(refname) %(objectname) %(symref)", BRANCH_REF, REMOTE_REF],
        path,
    )
    return f"{checkouts}\0{refs}"


def _fingerprint(path: Path) -> Fingerprint | None:
    """The stat of everything `_signature` reads, or None when the git folder cannot be
    found without git (then git always runs).
    """
    common = _common_dir(path)
    if common is None:
        return None
    entries: list[tuple[str, int, int, int]] = []

    def add(file: Path) -> None:
        try:
            stat = file.stat()
        except OSError:
            entries.append((str(file), -1, -1, -1))
            return
        # The inode too: a ref is rewritten as a new file of the same size, maybe within
        # one tick of a coarse clock.
        entries.append((str(file), stat.st_mtime_ns, stat.st_size, stat.st_ino))

    add(common / "HEAD")
    add(common / "packed-refs")
    for refs in ("refs/heads", "refs/remotes", "reftable"):
        for root, dirs, files in os.walk(common / refs):
            dirs.sort()
            for name in sorted(files):
                add(Path(root) / name)
    worktrees = common / "worktrees"
    add(worktrees)
    with suppress(OSError):
        for record in sorted(worktrees.iterdir()):
            for name in ("HEAD", "gitdir", "locked"):
                add(record / name)
            # A worktree folder deleted by hand is shown as prunable. The path may be
            # relative to the record (`worktree.useRelativePaths`).
            with suppress(OSError, UnicodeDecodeError):
                add(record / (record / "gitdir").read_text().strip())
    return tuple(entries)


def _common_dir(path: Path) -> Path | None:
    """The repository's shared git folder: `.git` itself, or, for a checkout whose `.git`
    is a file, the folder it points to and that folder's `commondir`.
    """
    dot_git = path / ".git"
    try:
        if dot_git.is_dir():
            return dot_git
        line = dot_git.read_text().strip()
    except (OSError, UnicodeDecodeError):
        return None
    if not line.startswith("gitdir:"):
        return None
    git_dir = (path / line.removeprefix("gitdir:").strip()).resolve()
    try:
        common = (git_dir / "commondir").read_text().strip()
    except FileNotFoundError:
        return git_dir if git_dir.is_dir() else None
    except (OSError, UnicodeDecodeError):
        return None
    return (git_dir / common).resolve()
