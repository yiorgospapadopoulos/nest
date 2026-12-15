"""B177.3, B177.3.1: several in-place chats (or a chat and the user) in one folder.

Whose a file is comes from what each chat's engine reported editing; a change no engine
reported is shared only when more than one chat's turn was running.
"""

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import httpx
import pytest

from nestd.events import types
from nestd.providers.base import ToolUseBlock
from tests.api_client import Api, running_api
from tests.async_support import until
from tests.fake_provider import FakeRun, Turn, reply
from tests.fakes import FakeClock, FakeSecretStore
from tests.git_support import git, init_repo, with_origin
from tests.test_api_sessions import create, notified, reach

APPROVE = {"commit_message": "Commit work", "open_pr": False, "push": False}


@pytest.fixture
async def api(tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore) -> AsyncIterator[Api]:
    repo = init_repo(tmp_path / "repo")
    with_origin(repo, tmp_path / "origin.git")
    async with running_api(tmp_path, clock, secrets) as running:
        await running.http.post("/api/repos", json={"path": str(repo)})
        yield running


def edits(
    files: dict[str, str],
    *,
    reported: bool = True,
    started: asyncio.Event | None = None,
    release: asyncio.Event | None = None,
    then: Turn | None = None,
) -> Turn:
    """A turn that writes `files`, reported as the engine's own Write calls unless
    `reported` is false (a shell command's), then waits for `release` when given.
    """
    finish = then or reply("Done.")

    async def turn(run: FakeRun) -> None:
        cwd = Path(run.spec.cwd)
        blocks: list[ToolUseBlock] = []
        for name, content in files.items():
            path = cwd / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content, encoding="utf-8")
            blocks.append(
                ToolUseBlock(
                    id=f"write-{name}",
                    name="Write",
                    input={"file_path": str(path), "content": content},
                )
            )
        if reported:
            await run.sink.message(list(blocks), None)
        if started is not None:
            started.set()
        if release is not None:
            await release.wait()
        await finish(run)

    return turn


def gated(started: asyncio.Event, release: asyncio.Event, then: Turn) -> Turn:
    """A turn that signals `started`, waits for `release`, then does `then`."""

    async def turn(run: FakeRun) -> None:
        started.set()
        await release.wait()
        await then(run)

    return turn


async def approve(api: Api, session_id: str, body: dict[str, Any]) -> httpx.Response:
    if "expected_fingerprint" not in body:
        diff = await api.http.get(f"/api/sessions/{session_id}/diff")
        body = {**body, "expected_fingerprint": diff.json()["fingerprint"]}
    return await api.http.post(f"/api/sessions/{session_id}/approve", json=body)


async def files_of(api: Api, session_id: str) -> dict[str, Any]:
    diff = (await api.http.get(f"/api/sessions/{session_id}/diff")).json()
    return {f["path"]: f for f in diff["files"]}


async def first_user_message(api: Api, session_id: str) -> int:
    events = (await api.http.get(f"/api/sessions/{session_id}/events")).json()
    return next(e["id"] for e in events if e["type"] == types.SESSION_USER_MESSAGE)


async def pending_review(api: Api, session_id: str) -> dict[str, Any] | None:
    items = (await api.http.get("/api/approvals", params={"status": "pending"})).json()
    return next((a for a in items if a["session_id"] == session_id and a["kind"] == "review"), None)


async def review_notices(api: Api, session_id: str) -> int:
    events = (await api.http.get(f"/api/sessions/{session_id}/events")).json()
    return sum(
        1 for e in events if e["type"] == types.NOTIFY and e["payload"]["kind"] == "review_ready"
    )


async def held_back(api: Api, session_id: str) -> list[str]:
    review = await pending_review(api, session_id)
    return [] if review is None else review["payload"].get("held_back_paths", [])


def chats(peers: list[dict[str, Any]]) -> list[str | None]:
    return [peer["session_id"] for peer in peers]


async def two_at_once(api: Api, first: Turn, second: Turn) -> tuple[str, str, asyncio.Event]:
    """Chat A runs `first` until released; chat B runs `second` meanwhile, to its end."""
    started, release = asyncio.Event(), asyncio.Event()
    api.provider.script(gated(started, release, first), second)
    chat_a = str((await create(api, mode="in_place", prompt="Chat A"))["id"])
    await started.wait()
    chat_b = str((await create(api, mode="in_place", prompt="Chat B"))["id"])
    await reach(api, chat_b, "idle", results=1)
    return chat_a, chat_b, release


async def test_two_chats_at_once_on_different_files_each_approve_their_own(api: Api) -> None:
    repo = api.ctx.repos.get("repo").path
    chat_a, chat_b, release = await two_at_once(
        api, edits({"only_a.txt": "a\n"}), edits({"only_b.txt": "b\n"})
    )
    release.set()
    await reach(api, chat_a, "idle", results=1)

    files_a, files_b = await files_of(api, chat_a), await files_of(api, chat_b)
    assert list(files_a) == ["only_a.txt"]
    assert list(files_b) == ["only_b.txt"]
    assert files_a["only_a.txt"]["shared"] is None
    assert files_b["only_b.txt"]["shared"] is None

    assert (await approve(api, chat_a, {**APPROVE, "files": ["only_a.txt"]})).status_code == 200
    assert (await approve(api, chat_b, {**APPROVE, "files": ["only_b.txt"]})).status_code == 200
    assert git(repo, "show", "HEAD~1:only_a.txt") == "a\n"
    assert git(repo, "show", "HEAD:only_b.txt") == "b\n"


async def test_a_turn_has_other_reviews_checked_again_only_when_it_changed_their_files(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Every check reads the whole folder, for each chat that waits for review."""
    checked: list[str] = []

    async def refs_moved(repo: str) -> None:
        checked.append(repo)

    monkeypatch.setattr(api.ctx.reactions, "refs_moved", refs_moved)
    api.provider.script(edits({"a.txt": "a\n"}), edits({"b.txt": "b\n"}), edits({"a.txt": "c\n"}))
    for prompt in ("Chat A", "Chat B"):
        chat = str((await create(api, mode="in_place", prompt=prompt))["id"])
        await notified(api, chat, "review_ready")
    assert checked == []

    await create(api, mode="in_place", prompt="Chat C")
    await until(lambda: checked == ["repo"])


async def test_the_same_file_is_held_back_and_one_pick_updates_the_reviews_in_place(
    api: Api,
) -> None:
    repo = api.ctx.repos.get("repo").path
    chat_a, chat_b, release = await two_at_once(
        api,
        edits({"shared.txt": "from A\n", "only_a.txt": "a\n"}),
        edits({"shared.txt": "from B\n"}),
    )
    release.set()
    await reach(api, chat_a, "idle", results=1)

    async def both_held() -> bool:
        return await held_back(api, chat_a) == ["shared.txt"] and await held_back(api, chat_b) == [
            "shared.txt"
        ]

    await until(both_held)
    shared_a = (await files_of(api, chat_a))["shared.txt"]["shared"]
    assert chats(shared_a["others"]) == [chat_b]
    assert (await files_of(api, chat_a))["only_a.txt"]["shared"] is None
    refused = await approve(api, chat_a, {**APPROVE, "files": ["shared.txt"]})
    assert refused.status_code == 409
    assert refused.json()["code"] == "shared_files_held_back"

    review_a, review_b = await pending_review(api, chat_a), await pending_review(api, chat_b)
    notices_a, notices_b = await review_notices(api, chat_a), await review_notices(api, chat_b)
    picked = await api.http.post(
        f"/api/sessions/{chat_a}/shared-files",
        json={
            "path": "shared.txt",
            "owner_session_id": chat_b,
            "expected_oid": shared_a["content_oid"],
        },
    )
    assert picked.status_code == 200, picked.text
    after = {f["path"]: f for f in picked.json()["files"]}["shared.txt"]["shared"]
    assert after["taken_by"] == chat_b

    # The same reviews, said again: no new review, no new notification.
    await until(lambda: _held_back_is(api, chat_b, []))
    await until(lambda: _held_back_is(api, chat_a, []))
    assert (await pending_review(api, chat_a) or {})["id"] == (review_a or {})["id"]
    assert (await pending_review(api, chat_b) or {})["id"] == (review_b or {})["id"]
    assert await review_notices(api, chat_a) == notices_a
    assert await review_notices(api, chat_b) == notices_b

    approved = await approve(api, chat_b, {**APPROVE, "files": ["shared.txt"]})
    assert approved.status_code == 200, approved.text
    assert git(repo, "show", "HEAD:shared.txt") == "from A\n"


async def test_a_stale_pick_is_refused(api: Api) -> None:
    chat_a, chat_b, release = await two_at_once(
        api, edits({"shared.txt": "A\n"}), edits({"shared.txt": "B\n"})
    )
    release.set()
    await reach(api, chat_a, "idle", results=1)
    refused = await api.http.post(
        f"/api/sessions/{chat_a}/shared-files",
        json={"path": "shared.txt", "owner_session_id": chat_b, "expected_oid": "0" * 40},
    )
    assert refused.status_code == 409
    assert refused.json()["code"] == "review_changed"


async def test_a_shell_edit_while_two_chats_run_is_shared_with_a_pick(api: Api) -> None:
    chat_a, chat_b, release = await two_at_once(
        api, reply("Nothing."), edits({"tool.txt": "formatted\n"}, reported=False)
    )
    release.set()
    await reach(api, chat_a, "idle", results=1)

    shared_b = (await files_of(api, chat_b))["tool.txt"]["shared"]
    assert chats(shared_b["others"]) == [chat_a]
    assert shared_b["held_back"] is True
    shared_a = (await files_of(api, chat_a))["tool.txt"]["shared"]
    assert chats(shared_a["others"]) == [chat_b]


async def test_a_shell_edit_by_the_only_chat_running_is_its_own(api: Api) -> None:
    api.provider.script(edits({"tool.txt": "formatted\n"}, reported=False))
    chat = str((await create(api, mode="in_place", prompt="Format"))["id"])
    await reach(api, chat, "idle", results=1)
    assert (await files_of(api, chat))["tool.txt"]["shared"] is None


async def test_a_chats_own_running_turn_never_names_the_user(api: Api) -> None:
    api.provider.script(edits({"f.txt": "one\n"}))
    chat = str((await create(api, mode="in_place", prompt="First"))["id"])
    await reach(api, chat, "idle", results=1)

    started, release = asyncio.Event(), asyncio.Event()
    api.provider.script(edits({"f.txt": "two\n"}, started=started, release=release))
    await api.http.post(f"/api/sessions/{chat}/messages", json={"text": "again"})
    await started.wait()
    assert (await files_of(api, chat))["f.txt"]["shared"] is None
    release.set()
    await reach(api, chat, "idle", results=2)


async def test_the_user_is_named_only_for_an_edit_made_while_no_chat_worked(api: Api) -> None:
    repo = api.ctx.repos.get("repo").path
    # An uncommitted edit from before Nest kept track: unknown, not the user's.
    (repo / "README.md").write_text("before\n", encoding="utf-8")
    api.provider.script(edits({"README.md": "before + agent\n"}))
    chat = str((await create(api, mode="in_place", prompt="Edit readme"))["id"])
    await reach(api, chat, "idle", results=1)
    others = (await files_of(api, chat))["README.md"]["shared"]["others"]
    assert [peer["kind"] for peer in others] == ["unknown"]

    picked = await api.http.post(
        f"/api/sessions/{chat}/shared-files",
        json={"path": "README.md", "owner_session_id": chat},
    )
    assert picked.json()["files"][0]["shared"]["held_back"] is False

    # An edit after the chat's turn, with no chat working: the user's, and the pick goes.
    (repo / "README.md").write_text("user after\n", encoding="utf-8")
    shared = (await files_of(api, chat))["README.md"]["shared"]
    assert {"kind": "you", "session_id": None, "title": "You"} in shared["others"]
    assert shared["held_back"] is True


async def test_an_archived_chat_is_never_offered_to_take_a_file(api: Api) -> None:
    chat_a, chat_b, release = await two_at_once(
        api, edits({"shared.txt": "A\n"}), edits({"shared.txt": "B\n"})
    )
    release.set()
    await reach(api, chat_a, "idle", results=1)
    await api.http.patch(f"/api/sessions/{chat_b}", json={"archived": True})

    shared = (await files_of(api, chat_a))["shared.txt"]["shared"]
    assert [peer["kind"] for peer in shared["others"]] == ["unknown"]
    refused = await api.http.post(
        f"/api/sessions/{chat_a}/shared-files",
        json={"path": "shared.txt", "owner_session_id": chat_b},
    )
    assert refused.status_code == 422

    # Back from the archive, its edits are its own again.
    await api.http.patch(f"/api/sessions/{chat_b}", json={"archived": False})
    assert chats((await files_of(api, chat_a))["shared.txt"]["shared"]["others"]) == [chat_b]
    assert chats((await files_of(api, chat_b))["shared.txt"]["shared"]["others"]) == [chat_a]


async def test_another_chat_being_retitled_keeps_the_review(api: Api) -> None:
    chat_a, chat_b, release = await two_at_once(
        api, edits({"shared.txt": "A\n"}), edits({"shared.txt": "B\n"})
    )
    release.set()
    await reach(api, chat_a, "idle", results=1)
    seen = (await api.http.get(f"/api/sessions/{chat_a}/diff")).json()
    await api.http.patch(f"/api/sessions/{chat_b}", json={"title": "Renamed"})
    await api.http.post(
        f"/api/sessions/{chat_a}/shared-files",
        json={"path": "shared.txt", "owner_session_id": chat_a},
    )
    picked = (await api.http.get(f"/api/sessions/{chat_a}/diff")).json()
    assert seen["fingerprint"] != picked["fingerprint"]
    await api.http.patch(f"/api/sessions/{chat_b}", json={"title": "Renamed again"})
    ok = await approve(
        api,
        chat_a,
        {**APPROVE, "files": ["shared.txt"], "expected_fingerprint": picked["fingerprint"]},
    )
    assert ok.status_code == 200, ok.text


async def test_a_partial_commit_from_a_terminal_keeps_the_rest_in_the_review(
    api: Api, tmp_path: Path
) -> None:
    repo = api.ctx.repos.get("repo").path
    (repo / "notes.txt").write_text("one\ntwo\n", encoding="utf-8")
    git(repo, "add", "notes.txt")
    git(repo, "commit", "-m", "Notes")
    api.provider.script(edits({"notes.txt": "ONE\ntwo\nTHREE\n"}))
    chat = str((await create(api, mode="in_place", prompt="Edit notes"))["id"])
    await reach(api, chat, "idle", results=1)

    # Commit only the first change, as `git add -p` would.
    part = tmp_path / "part.txt"
    part.write_text("ONE\ntwo\n", encoding="utf-8")
    blob = git(repo, "hash-object", "-w", str(part)).strip()
    git(repo, "update-index", "--cacheinfo", f"100644,{blob},notes.txt")
    git(repo, "commit", "-m", "Part of it")

    files = await files_of(api, chat)
    assert list(files) == ["notes.txt"]
    assert files["notes.txt"]["additions"] == 1


async def test_a_rewind_sent_after_the_other_chat_edited_is_refused_then_confirmed(
    api: Api,
) -> None:
    repo = api.ctx.repos.get("repo").path
    api.provider.script(edits({"shared.txt": "from A\n"}))
    chat_a = str((await create(api, mode="in_place", prompt="Chat A"))["id"])
    await reach(api, chat_a, "idle", results=1)
    message = await first_user_message(api, chat_a)
    preview = (
        await api.http.get(
            f"/api/sessions/{chat_a}/rewind", params={"message": message, "restore": "code"}
        )
    ).json()
    assert preview["shared_files"] == []

    # Chat B edits the file after the preview was read.
    api.provider.script(edits({"shared.txt": "from B\n"}))
    chat_b = str((await create(api, mode="in_place", prompt="Chat B"))["id"])
    await reach(api, chat_b, "idle", results=1)

    refused = await api.http.post(
        f"/api/sessions/{chat_a}/rewind", json={"message": message, "restore": "code"}
    )
    assert refused.status_code == 409
    assert refused.json()["code"] == "shared_rewind"
    assert chats(refused.json()["shared_files"][0]["others"]) == [chat_b]
    assert (repo / "shared.txt").read_text(encoding="utf-8") == "from B\n"

    confirmed = await api.http.post(
        f"/api/sessions/{chat_a}/rewind",
        json={"message": message, "restore": "code", "confirm_shared": True},
    )
    assert confirmed.status_code == 200, confirmed.text
    assert not (repo / "shared.txt").exists()


async def test_a_rewind_leaves_the_files_only_another_chat_changed(api: Api) -> None:
    repo = api.ctx.repos.get("repo").path
    chat_a, _, release = await two_at_once(
        api, edits({"only_a.txt": "a\n"}), edits({"only_b.txt": "b\n"})
    )
    release.set()
    await reach(api, chat_a, "idle", results=1)
    message = await first_user_message(api, chat_a)

    preview = (
        await api.http.get(
            f"/api/sessions/{chat_a}/rewind", params={"message": message, "restore": "code"}
        )
    ).json()
    assert preview["files_changed"] == ["only_a.txt"]
    assert preview["shared_files"] == []
    done = await api.http.post(
        f"/api/sessions/{chat_a}/rewind", json={"message": message, "restore": "code"}
    )
    assert done.status_code == 200, done.text
    assert not (repo / "only_a.txt").exists()
    assert (repo / "only_b.txt").read_text(encoding="utf-8") == "b\n"


async def test_the_user_editing_after_a_turn_makes_its_rewind_ask(api: Api) -> None:
    repo = api.ctx.repos.get("repo").path
    api.provider.script(edits({"README.md": "agent\n"}))
    chat = str((await create(api, mode="in_place", prompt="Edit readme"))["id"])
    await reach(api, chat, "idle", results=1)
    (repo / "README.md").write_text("user tweak\n", encoding="utf-8")
    message = await first_user_message(api, chat)

    refused = await api.http.post(
        f"/api/sessions/{chat}/rewind", json={"message": message, "restore": "code"}
    )
    assert refused.status_code == 409
    assert refused.json()["shared_files"] == [
        {"path": "README.md", "others": [{"kind": "you", "session_id": None, "title": "You"}]}
    ]
    assert "later edits by you" in refused.json()["detail"]


async def test_a_committed_file_another_chat_edits_later_is_not_reopened(api: Api) -> None:
    # Two turns: the first one's content is never committed as such.
    api.provider.script(edits({"solo.txt": "one\n"}), edits({"solo.txt": "one more\n"}))
    chat_a = str((await create(api, mode="in_place", prompt="Solo A"))["id"])
    await reach(api, chat_a, "idle", results=1)
    await api.http.post(f"/api/sessions/{chat_a}/messages", json={"text": "Again"})
    await reach(api, chat_a, "idle", results=2)
    assert (await approve(api, chat_a, {**APPROVE, "files": ["solo.txt"]})).status_code == 200

    api.provider.script(edits({"solo.txt": "two\n"}))
    chat_b = str((await create(api, mode="in_place", prompt="Solo B"))["id"])
    await reach(api, chat_b, "idle", results=1)
    assert (await files_of(api, chat_b))["solo.txt"]["shared"] is None
    assert await files_of(api, chat_a) == {}
    assert await pending_review(api, chat_a) is None


async def test_a_file_given_to_a_chat_and_committed_is_not_shared_with_the_next(
    api: Api,
) -> None:
    chat_a, chat_b, release = await two_at_once(
        api, edits({"shared.txt": "from A\n"}), edits({"shared.txt": "from B\n"})
    )
    release.set()
    await reach(api, chat_a, "idle", results=1)
    shared = (await files_of(api, chat_a))["shared.txt"]["shared"]
    picked = await api.http.post(
        f"/api/sessions/{chat_a}/shared-files",
        json={
            "path": "shared.txt",
            "owner_session_id": chat_b,
            "expected_oid": shared["content_oid"],
        },
    )
    assert picked.status_code == 200, picked.text
    assert (await approve(api, chat_b, {**APPROVE, "files": ["shared.txt"]})).status_code == 200

    api.provider.script(edits({"shared.txt": "from C\n"}))
    chat_c = str((await create(api, mode="in_place", prompt="Chat C"))["id"])
    await reach(api, chat_c, "idle", results=1)
    assert (await files_of(api, chat_c))["shared.txt"]["shared"] is None
    assert await pending_review(api, chat_b) is None
    assert await files_of(api, chat_a) == {}


async def _held_back_is(api: Api, session_id: str, paths: list[str]) -> bool:
    review = await pending_review(api, session_id)
    return review is not None and review["payload"].get("held_back_paths", []) == paths
