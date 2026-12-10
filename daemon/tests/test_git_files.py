"""What Nest reads from a git folder without running git must be what git says (B177.8.14),
and anything unusual is left to git.
"""

import subprocess
from pathlib import Path

import pytest

from nestd.config.models import RepoConfig
from nestd.repos import places, service
from nestd.repos.git_files import ASK_GIT, checked_out, has_branch, worktree_branch
from nestd.repos.places import PlaceBook
from nestd.repos.service import PlaceReading, SelectedPlace, current_branch
from nestd.storage.db import Database
from tests.git_support import commit_file, git, init_repo


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    return init_repo(tmp_path / "demo")


def test_the_branch_of_a_folder_and_of_a_worktree(repo: Path, tmp_path: Path) -> None:
    git(repo, "worktree", "add", "-q", "-b", "agent/x", str(tmp_path / "tree"))

    assert checked_out(repo) == "main"
    assert checked_out(tmp_path / "tree") == "agent/x"
    assert worktree_branch(repo, tmp_path / "tree") == "agent/x"


def test_a_packed_branch_is_found_and_a_deleted_one_is_left_to_git(repo: Path) -> None:
    git(repo, "branch", "feature")
    git(repo, "branch", "feature-two")
    git(repo, "pack-refs", "--all")
    assert not (repo / ".git/refs/heads/main").exists()

    assert checked_out(repo) == "main"
    assert has_branch(repo, "feature")
    git(repo, "branch", "-D", "feature")
    assert not has_branch(repo, "feature")
    assert not has_branch(repo, "feature-")


def test_a_detached_head_and_a_branch_without_commits_have_no_branch(
    repo: Path, tmp_path: Path
) -> None:
    git(repo, "checkout", "-q", "--detach")
    empty = tmp_path / "empty"
    empty.mkdir()
    git(empty, "init", "-q")

    assert checked_out(repo) is None
    assert checked_out(empty) is None


async def test_what_is_unusual_is_asked_of_git(repo: Path, tmp_path: Path) -> None:
    git(repo, "symbolic-ref", "refs/heads/alias", "refs/heads/main")
    git(repo, "symbolic-ref", "HEAD", "refs/heads/alias")
    plain = tmp_path / "plain"
    plain.mkdir()
    (tmp_path / "broken").mkdir()
    (tmp_path / "broken" / ".git").write_text("gitdir: nowhere")

    assert checked_out(repo) is ASK_GIT
    assert await current_branch(repo) == "main"
    for folder in (plain, tmp_path / "broken", tmp_path / "gone"):
        assert checked_out(folder) is ASK_GIT
        assert await current_branch(folder) is None


async def test_refs_kept_in_tables_are_asked_of_git(tmp_path: Path) -> None:
    folder = tmp_path / "tables"
    folder.mkdir()
    try:
        git(folder, "init", "-q", "-b", "main", "--ref-format=reftable")
    except subprocess.CalledProcessError:
        pytest.skip("this git has no reftable")
    commit_file(folder, "a.txt")

    assert checked_out(folder) is ASK_GIT
    assert await current_branch(folder) == "main"


def test_a_worktree_of_another_project_is_left_to_git(repo: Path, tmp_path: Path) -> None:
    other = init_repo(tmp_path / "other")
    git(other, "worktree", "add", "-q", "-b", "x", str(tmp_path / "theirs"))
    moved = tmp_path / "moved"
    git(repo, "worktree", "add", "-q", "-b", "y", str(tmp_path / "ours"))
    (tmp_path / "ours").rename(moved)  # git still looks for it where it was

    assert worktree_branch(repo, tmp_path / "theirs") is None
    assert worktree_branch(repo, moved) is None
    assert worktree_branch(repo, repo) is None


async def test_the_usual_project_is_read_without_git(
    repo: Path, db: Database, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def no_git(*_args: object) -> str:
        raise AssertionError("git ran")

    for module in (service, places):
        monkeypatch.setattr(module, "run_hardened_git", no_git)

    assert await current_branch(repo) == "main"
    demo = RepoConfig(name="demo", path=repo)
    await db.execute("INSERT INTO selected_places (repo, branch) VALUES ('demo', 'main')")
    assert await PlaceBook(db).current([demo]) == {
        "demo": PlaceReading(SelectedPlace(branch="main"))
    }
