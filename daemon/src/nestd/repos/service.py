"""Register existing checkouts or plain folders (D041) and manage their per-repo config."""

import asyncio
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from fnmatch import fnmatchcase
from pathlib import Path, PurePosixPath
from typing import Protocol

from pydantic import BaseModel, JsonValue, ValidationError

from nestd.config.loader import (
    delete_repo,
    load_project_order,
    load_repos,
    save_project_order,
    save_repo,
)
from nestd.config.models import RepoConfig, WorktreeConfig
from nestd.errors import ConflictError, InvalidInputError, NotFoundError
from nestd.events import types
from nestd.events.bus import EventBus
from nestd.gitops.hardened import run_hardened_git
from nestd.gitops.remotes import push_urls, scrub_credentials
from nestd.gitops.runner import GitError, run_command
from nestd.paths import AppPaths
from nestd.repos.git_files import ASK_GIT, BRANCH_REF, checked_out

FALLBACK_BRANCH = "main"
REMOTE_REF = "refs/remotes/"
# Project settings outside `[worktree]` that `edit` sets.
_TOP_LEVEL_KEYS = frozenset({"icon", "icon_color", "default_branch", "remote_url", "triggers"})
# Settings only a git repository has (D104, B148).
_GIT_KEYS = frozenset({"default_branch", "remote_url", "triggers"})
# General's chats have no project (B110): a built-in plain folder Nest owns, never saved
# as a repo config or listed with the projects.
GENERAL = "general"
LINK_PATTERNS = (".env", ".env.*", "*.local", "*.local.*")
SKIPPED_DIRS = frozenset({"node_modules", ".venv", "venv", "dist", "build", ".git"})


class SelectedPlace(BaseModel):
    """Where the user last clicked in a project's branch map (B131): a branch, or the
    linked worktree at `worktree_path`, which is on `branch`.
    """

    branch: str
    worktree_path: Path | None = None


@dataclass(frozen=True)
class PlaceReading:
    """A repo's selected place, or the name of one found gone and not yet cleared."""

    place: SelectedPlace | None = None
    gone: str | None = None


class SelectedPlaces(Protocol):
    """The projects' selected places (`repos/places.py`)."""

    async def current(self, repos: Sequence[RepoConfig]) -> Mapping[str, PlaceReading]:
        """The selected place of each of `repos` that has one, by the repo's name, if it is
        still there."""
        ...


class RepoView(RepoConfig):
    """A repo as clients see it: its config, the branch checked out in its folder now, read
    fresh from git (B55), and its selected place.

    `current_branch` is None when HEAD is detached, the branch has no commits yet, or the
    folder is not a git repository. `selected_place_gone` names a selected place that went
    away, until a client has told the user and cleared it.
    """

    current_branch: str | None = None
    selected_place: SelectedPlace | None = None
    selected_place_gone: str | None = None


class RepoNotFoundError(NotFoundError):
    pass


class RepoExistsError(ConflictError):
    pass


class InvalidRepoError(InvalidInputError):
    pass


class RepoFolderMissingError(ConflictError):
    pass


class RepoInUseError(ConflictError):
    pass


class RepoUnreadableError(ConflictError):
    """git refused to read the repo, such as a broken `.git/config`."""

    def __init__(self, error: GitError) -> None:
        lines = error.stderr.strip().splitlines() or [str(error)]
        super().__init__(scrub_credentials(lines[0]))


class BuiltInRepoError(ConflictError):
    def __init__(self) -> None:
        super().__init__("General is built in and cannot be changed or removed")


class NotAGitRepositoryError(ConflictError):
    """A git action asked of a plain folder project (D041)."""

    code = "not_a_git_repository"

    def __init__(self, name: str) -> None:
        super().__init__(f"{name} is not a git repository")

    def payload(self) -> dict[str, JsonValue]:
        return {"detail": str(self), "code": self.code}


def require_folder(repo: RepoConfig) -> None:
    """Git, and so worktrees and sessions, need the repo's folder on disk."""
    if not repo.path.is_dir():
        msg = f"the folder of repo {repo.name!r} no longer exists: {repo.path}"
        raise RepoFolderMissingError(msg)


def is_link_candidate(path: str) -> bool:
    """Gitignored files worth symlinking into worktrees, such as `.env` and `*.local`."""
    if path.endswith("/"):
        return False
    parts = PurePosixPath(path).parts
    if SKIPPED_DIRS.intersection(parts[:-1]):
        return False
    return any(fnmatchcase(parts[-1], pattern) for pattern in LINK_PATTERNS)


class RepoService:
    def __init__(
        self,
        paths: AppPaths,
        bus: EventBus | None = None,
        places: SelectedPlaces | None = None,
    ) -> None:
        self._paths = paths
        self._bus = bus
        self._places = places

    def list_repos(self) -> list[RepoConfig]:
        """In the saved project order (D090); repos it does not name follow in file order."""
        return _in_order(load_repos(self._paths), load_project_order(self._paths))

    async def reorder(self, names: list[str]) -> list[RepoConfig]:
        """Save `names` as the project order: known repos, first mention wins, then the
        repos left out in their current order. Announced to other devices.
        """
        repos = _in_order(self.list_repos(), names)
        order = [repo.name for repo in repos]
        save_project_order(self._paths, order)
        if self._bus is not None:
            await self._bus.publish(types.REPOS_REORDERED, {"order": list[JsonValue](order)})
        return repos

    def get(self, name: str) -> RepoConfig:
        if name == GENERAL:
            return self.general()
        for repo in load_repos(self._paths):
            if repo.name == name:
                return repo
        msg = f"unknown repo {name!r}"
        raise RepoNotFoundError(msg)

    def general(self) -> RepoConfig:
        """General's folder, created on first use (B110)."""
        self._paths.general_dir.mkdir(parents=True, exist_ok=True)
        return RepoConfig(name=GENERAL, path=self._paths.general_dir, git=False)

    def registered(self, name: str) -> RepoConfig:
        """A repo the user registered, which they may change or remove; not General."""
        if name == GENERAL:
            raise BuiltInRepoError
        return self.get(name)

    async def current(self, name: str) -> RepoConfig:
        """The repo, after checking whether a plain folder has become a git repository."""
        return await self._detect_git(await asyncio.to_thread(self.get, name))

    async def list_current(self) -> list[RepoConfig]:
        repos = await asyncio.to_thread(self.list_repos)
        return await asyncio.gather(*(self._detect_git(repo) for repo in repos))

    async def has_git(self, name: str) -> bool:
        """Unknown repos count as git: the git commands that follow report their errors."""
        try:
            return (await self.current(name)).git
        except RepoNotFoundError:
            return True

    async def view(self, repo: RepoConfig) -> RepoView:
        return (await self.views([repo]))[0]

    async def views(self, repos: Sequence[RepoConfig]) -> list[RepoView]:
        """Every repo as clients see it, all read at the same time (B177.8.14)."""
        branches, places = await asyncio.gather(
            asyncio.gather(*(self._branch(repo) for repo in repos)), self._selected(repos)
        )
        views: list[RepoView] = []
        for repo, branch in zip(repos, branches, strict=True):
            reading = places.get(repo.name, PlaceReading())
            views.append(
                RepoView(
                    **repo.model_dump(),
                    current_branch=branch,
                    selected_place=reading.place,
                    selected_place_gone=reading.gone,
                )
            )
        return views

    async def _branch(self, repo: RepoConfig) -> str | None:
        return await current_branch(repo.path) if repo.git else None

    async def _selected(self, repos: Sequence[RepoConfig]) -> Mapping[str, PlaceReading]:
        if self._places is None:
            return {}
        return await self._places.current([repo for repo in repos if repo.git])

    async def git_repo(self, name: str) -> RepoConfig:
        """The repo, which must be a git repository whose folder exists."""
        repo = await self.current(name)
        require_folder(repo)
        if not repo.git:
            raise NotAGitRepositoryError(name)
        return repo

    async def branches(self, name: str) -> list[str]:
        """The repo's local branches, sorted."""
        repo = await self.git_repo(name)
        output = await run_hardened_git(
            ["for-each-ref", "--format=%(refname)", BRANCH_REF], repo.path
        )
        return sorted(line.removeprefix(BRANCH_REF) for line in output.splitlines())

    async def require_git(self, name: str) -> None:
        if not await self.has_git(name):
            raise NotAGitRepositoryError(name)

    async def register(self, path: Path, name: str | None = None) -> RepoConfig:
        """A git work tree's root, or a folder outside any work tree as a plain folder.
        A leading `~` is this machine's home, also for a path typed on another one."""
        try:
            path = await asyncio.to_thread(path.expanduser)
        except RuntimeError as error:
            msg = f"{path}: no user {path.parts[0].removeprefix('~')} on this machine"
            raise InvalidRepoError(msg) from error
        root = await _work_tree_root(path)
        plain = root is None
        if root is None:
            root = await asyncio.to_thread(path.resolve)
        try:
            repo = RepoConfig(
                name=name or _slug(root.name),
                path=root,
                git=not plain,
                default_branch=None if plain else await _default_branch(root),
                remote_url=None if plain else await _origin_push_url(root),
            )
        except ValidationError as error:
            msg = f"invalid repo name {name!r}"
            raise InvalidRepoError(msg) from error
        if repo.name.lower() == GENERAL:
            msg = f"the name {GENERAL} is kept for General's chats; choose another name"
            raise InvalidRepoError(msg)
        for existing in load_repos(self._paths):
            if existing.name == repo.name:
                msg = f"repo {repo.name!r} already exists"
                raise RepoExistsError(msg)
            if existing.path == root:
                msg = f"{root} is already registered as {existing.name!r}"
                raise RepoExistsError(msg)
        save_repo(self._paths, repo)
        await self.announce(types.REPO_ADDED, repo)
        return repo

    def update_worktree_config(self, name: str, config: WorktreeConfig) -> RepoConfig:
        repo = self.registered(name).model_copy(update={"worktree": config})
        save_repo(self._paths, repo)
        return repo

    async def edit(self, name: str, changes: dict[str, object]) -> RepoConfig:
        """Set some project settings: the `icon` keys, the default branch and push URL of a
        git repo, and the `[worktree]` keys (`default`, `link`, `setup`,
        `setup_timeout_seconds`, and B141's `folder`, `branch_prefix`, `clean_merged`,
        `submodules`), checked as when the config file is loaded, then save and
        announce the repo to other devices (IMP-09, B36, D104).
        """
        repo = self.registered(name)
        default_branch = repo.default_branch
        if _GIT_KEYS & changes.keys():
            if not repo.git:
                msg = f"{name} is not a git repository"
                raise InvalidRepoError(msg)
            branch = changes.get("default_branch")
            if branch is not None and branch not in await self.branches(name):
                msg = f"{branch!r} is not a local branch of {name}"
                raise InvalidRepoError(msg)
        top = {key: value for key, value in changes.items() if key in _TOP_LEVEL_KEYS}
        worktree = {key: value for key, value in changes.items() if key not in _TOP_LEVEL_KEYS}
        try:
            repo = RepoConfig.model_validate(
                {
                    **repo.model_dump(),
                    **top,
                    "worktree": {**repo.worktree.model_dump(), **worktree},
                }
            )
        except ValidationError as error:
            raise InvalidRepoError(_problems(error)) from None
        save_repo(self._paths, repo)
        await self.announce(types.REPO_UPDATED, repo)
        if repo.default_branch != default_branch and self._bus is not None:
            await self._bus.publish_ephemeral(types.REPO_BRANCHES_CHANGED, {"name": repo.name})
        return repo

    def confirm_remote_url(self, name: str, url: str) -> RepoConfig:
        """The user confirmed that origin may push to `url` (D050)."""
        repo = self.registered(name).model_copy(update={"remote_url": url})
        save_repo(self._paths, repo)
        return repo

    def unregister(self, name: str) -> None:
        """Delete the repo's config; its folder is never touched."""
        delete_repo(self._paths, self.registered(name).name)

    async def suggest_links(self, name: str) -> list[str]:
        repo = await self.git_repo(name)
        # --directory lists wholly ignored directories (node_modules/) as one entry.
        output = await run_hardened_git(
            ["ls-files", "--others", "--ignored", "--exclude-standard", "--directory", "-z"],
            repo.path,
        )
        return sorted(entry for entry in output.split("\0") if entry and is_link_candidate(entry))

    async def _detect_git(self, repo: RepoConfig) -> RepoConfig:
        """A plain folder whose root is now a git work tree (the user or the agent ran
        `git init`) becomes a git repo: saved and announced. A stat first keeps it cheap.
        """
        if (
            repo.git
            or repo.name == GENERAL
            or not await asyncio.to_thread((repo.path / ".git").exists)
        ):
            return repo
        try:
            toplevel = await run_hardened_git(["rev-parse", "--show-toplevel"], repo.path)
        except GitError:
            return repo
        if Path(toplevel.strip()) != repo.path:
            return repo
        updated = RepoConfig.model_validate(
            {
                **repo.model_dump(),
                "git": True,
                "default_branch": await _default_branch(repo.path),
            }
        )
        save_repo(self._paths, updated)
        await self.announce(types.REPO_UPDATED, updated)
        return updated

    async def announce(self, event_type: str, repo: RepoConfig) -> None:
        """Publish the repo as clients see it."""
        if self._bus is not None:
            view = await self.view(repo)
            await self._bus.publish(
                event_type, {"name": repo.name, "repo": view.model_dump(mode="json")}
            )


async def current_branch(path: Path) -> str | None:
    """The branch checked out at `path`; None when HEAD is detached or has no commits, or
    git cannot tell (the folder is gone). Git runs only where its files are unusual.
    """
    read = await asyncio.to_thread(checked_out, path)
    if read is not ASK_GIT:
        return read
    try:
        output = await run_hardened_git(["rev-parse", "--symbolic-full-name", "HEAD"], path)
    except GitError:
        return None
    ref = output.strip()
    # A detached HEAD reads as "HEAD".
    return ref.removeprefix(BRANCH_REF) if ref.startswith(BRANCH_REF) else None


async def _work_tree_root(path: Path) -> Path | None:
    """The canonical path of `path`, which must be the root of a git work tree; None
    when it is outside any work tree.
    """
    if not path.is_absolute():
        msg = f"{path} is not an absolute path"
        raise InvalidRepoError(msg)
    if not await asyncio.to_thread(path.is_dir):
        msg = f"{path} is not a directory"
        raise InvalidRepoError(msg)
    try:
        output = await run_hardened_git(["rev-parse", "--show-toplevel", "--show-prefix"], path)
    except GitError as error:
        if error.not_a_repository:
            return None
        msg = f"{path} cannot be read by git: {error.stderr.strip()}"
        raise InvalidRepoError(msg) from error
    toplevel, prefix = output.split("\n")[:2]
    if prefix:
        msg = f"{path} is not the root of a git work tree (the root is {toplevel})"
        raise InvalidRepoError(msg)
    return Path(toplevel)


async def _origin_push_url(root: Path) -> str | None:
    """origin's push URL when there is exactly one; otherwise the user confirms one later."""
    urls = await push_urls(root, run_command)
    return urls[0] if len(urls) == 1 else None


async def _default_branch(root: Path) -> str:
    for args in (
        ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"],
        ["symbolic-ref", "--quiet", "--short", "HEAD"],
    ):
        try:
            ref = (await run_hardened_git(args, root)).strip()
        except GitError:
            continue
        return ref.removeprefix("origin/")
    return FALLBACK_BRANCH


def _in_order(repos: list[RepoConfig], names: list[str]) -> list[RepoConfig]:
    """`repos` sorted by where `names` first names them; the rest keep their order after."""
    rank: dict[str, int] = {}
    for name in names:
        rank.setdefault(name, len(rank))
    return sorted(repos, key=lambda repo: rank.get(repo.name, len(rank)))


def _problems(error: ValidationError) -> str:
    """What pydantic found wrong, without its own prefixes ("Value error, ")."""
    return "; ".join(str(detail["msg"]).removeprefix("Value error, ") for detail in error.errors())


def _slug(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "-", name).lstrip("._-") or "repo"
