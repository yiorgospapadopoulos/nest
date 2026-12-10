"""What a git folder's own files say, without starting git (B177.8.14).

The project list asks every project for its branch, and a `git` process each made opening
the app slow. Only the plain cases are read here; where anything is unusual (refs kept in
tables, a symbolic branch, a broken folder) the answer is `ASK_GIT` or nothing, and the
caller runs git. These read the disk, so call them in a thread.
"""

import re
from enum import Enum
from pathlib import Path
from typing import Final, Literal

BRANCH_REF = "refs/heads/"
_COMMIT = re.compile(r"[0-9a-f]{40}([0-9a-f]{24})?")
_SYMBOLIC = "ref:"


class Unsure(Enum):
    ASK_GIT = "ask git"


ASK_GIT: Final = Unsure.ASK_GIT


def checked_out(path: Path) -> str | Literal[Unsure.ASK_GIT] | None:
    """The branch checked out at `path`, the root of a checkout; None when HEAD is detached
    or its branch has no commits."""
    git_dir = git_dir_of(path)
    common = None if git_dir is None else common_dir_of(git_dir)
    head = None if git_dir is None else _read(git_dir / "HEAD")
    if common is None or head is None or not _is_repository(common):
        return ASK_GIT
    if _COMMIT.fullmatch(head):
        return None
    branch = _branch(head)
    if branch is None:
        return ASK_GIT
    stored = _stored(common, branch)
    return branch if stored is True else None if stored is False else ASK_GIT


def has_branch(path: Path, branch: str) -> bool:
    """Whether the project at `path` surely has the local branch; False leaves it open."""
    common = common_dir(path)
    return common is not None and _is_repository(common) and _stored(common, branch) is True


def worktree_branch(repo: Path, worktree: Path) -> str | None:
    """The branch of the folder `worktree` when it surely is a linked worktree of the project
    at `repo` on a branch; None leaves it open."""
    common = common_dir(repo)
    git_dir = git_dir_of(worktree)
    if common is None or git_dir is None or git_dir.parent != common.resolve() / "worktrees":
        return None
    # Git knows the worktree by where its record says it is, not by where it was found.
    recorded = _read(git_dir / "gitdir")
    if recorded is None or (git_dir / recorded).resolve() != (worktree / ".git").resolve():
        return None
    return _branch(_read(git_dir / "HEAD") or "")


def common_dir(path: Path) -> Path | None:
    """The repository's shared git folder: `.git` itself, or, for a checkout whose `.git`
    is a file, the folder it points to and that folder's `commondir`.
    """
    git_dir = git_dir_of(path)
    return None if git_dir is None else common_dir_of(git_dir)


def git_dir_of(path: Path) -> Path | None:
    """The checkout's own git folder: `.git`, or the folder that file points to."""
    dot_git = path / ".git"
    if dot_git.is_dir():
        return dot_git
    line = _read(dot_git)
    if line is None or not line.startswith("gitdir:"):
        return None
    return (path / line.removeprefix("gitdir:").strip()).resolve()


def common_dir_of(git_dir: Path) -> Path | None:
    try:
        common = (git_dir / "commondir").read_text().strip()
    except FileNotFoundError:
        return git_dir if git_dir.is_dir() else None
    except (OSError, UnicodeDecodeError):
        return None
    return (git_dir / common).resolve()


def _is_repository(common: Path) -> bool:
    """What git itself looks for, and that refs are files: in tables, `refs/heads` is one."""
    return (common / "objects").is_dir() and (common / "refs" / "heads").is_dir()


def _branch(head: str) -> str | None:
    """The branch a HEAD file's text names."""
    if not head.startswith(_SYMBOLIC):
        return None
    ref = head.removeprefix(_SYMBOLIC).strip()
    return ref.removeprefix(BRANCH_REF) if ref.startswith(BRANCH_REF) else None


def _stored(common: Path, branch: str) -> bool | None:
    """Whether the branch points at a commit; None when its file says something else."""
    ref = f"{BRANCH_REF}{branch}"
    try:
        loose = (common / ref).read_text().strip()
    except (FileNotFoundError, NotADirectoryError, IsADirectoryError):
        loose = None
    except (OSError, UnicodeDecodeError):
        return None
    if loose is not None:
        return True if _COMMIT.fullmatch(loose) else None
    try:
        packed = (common / "packed-refs").read_text()
    except FileNotFoundError:
        return False
    except (OSError, UnicodeDecodeError):
        return None
    return any(line.endswith(f" {ref}") for line in packed.splitlines())


def _read(file: Path) -> str | None:
    try:
        return file.read_text().strip()
    except (OSError, UnicodeDecodeError):
        return None
