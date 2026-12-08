"""B177.3: several in-place chats (or a chat and the user) editing the same file safely."""

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import httpx
import pytest

from nestd.events import types
from tests.api_client import Api, running_api
from tests.async_support import until
from tests.fake_provider import FakeRun, Turn, edit, reply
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


async def approve(api: Api, session_id: str, body: dict[str, Any]) -> httpx.Response:
    if "expected_fingerprint" not in body:
        diff = await api.http.get(f"/api/sessions/{session_id}/diff")
        fingerprint = diff.json()["fingerprint"] if diff.status_code == 200 else ""
        body = {**body, "expected_fingerprint": fingerprint}
    return await api.http.post(f"/api/sessions/{session_id}/approve", json=body)


async def first_user_message(api: Api, session_id: str) -> int:
    events = (await api.http.get(f"/api/sessions/{session_id}/events")).json()
    return next(e["id"] for e in events if e["type"] == types.SESSION_USER_MESSAGE)


async def wait_turns(api: Api, session_id: str, count: int) -> None:
    async def done() -> bool:
        events = (await api.http.get(f"/api/sessions/{session_id}/events")).json()
        return sum(1 for e in events if e["type"] == types.SESSION_RESULT) >= count

    await until(done)
    await reach(api, session_id, "idle")


async def pending_review(api: Api, session_id: str) -> dict[str, Any] | None:
    items = (await api.http.get("/api/approvals", params={"status": "pending"})).json()
    return next((a for a in items if a["session_id"] == session_id and a["kind"] == "review"), None)


def gated_edit(
    files: dict[str, str],
    started: asyncio.Event,
    release: asyncio.Event,
    then: Turn | None = None,
) -> Turn:
    """A turn that writes `files`, signals `started`, waits for `release`, then finishes."""
    finish = then or reply("Done.")

    async def turn(run: FakeRun) -> None:
        cwd = Path(run.spec.cwd)
        for rel, content in files.items():
            path = cwd / rel
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content, encoding="utf-8")
        started.set()
        await release.wait()
        await finish(run)

    return turn


def shell_edit(command: str, then: Turn | None = None) -> Turn:
    """A turn that edits files through a shell command rather than a direct file write."""
    finish = then or reply("Done.")

    async def turn(run: FakeRun) -> None:
        proc = await asyncio.create_subprocess_exec(
            "/bin/sh", "-c", command, cwd=Path(run.spec.cwd)
        )
        assert await proc.wait() == 0
        await finish(run)

    return turn


async def test_overlapping_in_place_turns_mark_shared_and_hold_back_until_picked(
    api: Api,
) -> None:
    repo = api.ctx.repos.get("repo").path
    a_started = asyncio.Event()
    a_release = asyncio.Event()

    api.provider.script(
        gated_edit({"shared.txt": "from A\n", "only_a.txt": "a\n"}, a_started, a_release),
        edit({"shared.txt": "from A and B\n"}, reply("Done B.")),
    )

    chat_a = str((await create(api, mode="in_place", prompt="Chat A work"))["id"])
    await a_started.wait()
    chat_b = str((await create(api, mode="in_place", prompt="Chat B work"))["id"])
    await reach(api, chat_b, "idle")
    a_release.set()
    await reach(api, chat_a, "idle")
    await notified(api, chat_a, "review_ready")
    await notified(api, chat_b, "review_ready")

    # Chat B also edits its own file in a non-overlapping turn.
    api.provider.script(edit({"only_b.txt": "b\n"}, reply("Own file B.")))
    await api.http.post(f"/api/sessions/{chat_b}/messages", json={"text": "add own file"})
    await wait_turns(api, chat_b, 2)

    async def both_marked_shared() -> bool:
        return await _has_shared_payload(api, chat_a, "shared.txt") and await _has_shared_payload(
            api, chat_b, "shared.txt"
        )

    await until(both_marked_shared)

    diff_a = (await api.http.get(f"/api/sessions/{chat_a}/diff")).json()
    diff_b = (await api.http.get(f"/api/sessions/{chat_b}/diff")).json()
    file_a = {f["path"]: f for f in diff_a["files"]}
    file_b = {f["path"]: f for f in diff_b["files"]}

    assert file_a["only_a.txt"]["shared"] is None
    assert file_b["only_b.txt"]["shared"] is None
    assert file_a["shared.txt"]["shared"]["held_back"] is True
    assert file_a["shared.txt"]["shared"]["taken_by"] is None
    assert [p["session_id"] for p in file_a["shared.txt"]["shared"]["others"]] == [chat_b]
    assert file_b["shared.txt"]["shared"]["held_back"] is True
    assert [p["session_id"] for p in file_b["shared.txt"]["shared"]["others"]] == [chat_a]

    # Neither Approve can commit shared.txt while it is held back.
    refused_a = await approve(api, chat_a, {**APPROVE, "files": ["only_a.txt", "shared.txt"]})
    assert refused_a.status_code == 409
    assert refused_a.json()["code"] == "shared_files_held_back"
    assert refused_a.json()["paths"] == ["shared.txt"]

    refused_b = await approve(api, chat_b, {**APPROVE, "files": ["shared.txt"]})
    assert refused_b.status_code == 409
    assert refused_b.json()["code"] == "shared_files_held_back"

    # Chat A's own file commits normally while shared.txt stays held back in the tree.
    own_ok = await approve(api, chat_a, {**APPROVE, "files": ["only_a.txt"]})
    assert own_ok.status_code == 200, own_ok.text
    assert git(repo, "show", "HEAD:only_a.txt") == "a\n"
    assert (repo / "shared.txt").read_text(encoding="utf-8") == "from A and B\n"
    # Chat A keeps a pending review for the still-unassigned shared file.
    await until(lambda: _has_shared_payload(api, chat_a, "shared.txt"))

    # Picking Chat B unlocks shared.txt for Chat B and keeps it held back for Chat A.
    picked = await api.http.post(
        f"/api/sessions/{chat_a}/shared-files",
        json={"path": "shared.txt", "owner_session_id": chat_b},
    )
    assert picked.status_code == 200, picked.text
    picked_file_a = {f["path"]: f for f in picked.json()["files"]}["shared.txt"]
    assert picked_file_a["shared"]["taken_by"] == chat_b
    assert picked_file_a["shared"]["held_back"] is True

    diff_b_after = (await api.http.get(f"/api/sessions/{chat_b}/diff")).json()
    file_b_after = {f["path"]: f for f in diff_b_after["files"]}["shared.txt"]
    assert file_b_after["shared"]["taken_by"] == chat_b
    assert file_b_after["shared"]["held_back"] is False

    # Chat A still cannot commit shared.txt, while Chat B commits both only_b.txt and shared.txt.
    still_refused = await approve(api, chat_a, {**APPROVE, "files": ["shared.txt"]})
    assert still_refused.status_code == 409
    assert still_refused.json()["code"] == "shared_files_held_back"

    approved_b = await approve(api, chat_b, {**APPROVE, "files": ["only_b.txt", "shared.txt"]})
    assert approved_b.status_code == 200, approved_b.text
    assert git(repo, "show", "HEAD:only_b.txt") == "b\n"
    assert git(repo, "show", "HEAD:shared.txt") == "from A and B\n"
    await until(lambda: _no_pending_review(api, chat_a))


async def test_sequential_uncommitted_edits_and_later_edit_invalidating_claim(api: Api) -> None:
    api.provider.script(
        edit({"shared.txt": "v1\n"}, reply("First.")),
        edit({"shared.txt": "v2\n"}, reply("Second.")),
    )

    chat_a = str((await create(api, mode="in_place", prompt="Chat A"))["id"])
    await reach(api, chat_a, "idle")
    diff_a_solo = (await api.http.get(f"/api/sessions/{chat_a}/diff")).json()
    assert diff_a_solo["files"][0]["shared"] is None

    chat_b = str((await create(api, mode="in_place", prompt="Chat B"))["id"])
    await reach(api, chat_b, "idle")
    await until(lambda: _has_shared_payload(api, chat_a, "shared.txt"))

    # Claim shared.txt for Chat A.
    claim = await api.http.post(
        f"/api/sessions/{chat_a}/shared-files",
        json={"path": "shared.txt", "owner_session_id": chat_a},
    )
    assert claim.status_code == 200
    assert claim.json()["files"][0]["shared"]["held_back"] is False

    # Chat B edits shared.txt again -> content changes, invalidating the previous claim.
    api.provider.script(edit({"shared.txt": "v3\n"}, reply("Third.")))
    await api.http.post(f"/api/sessions/{chat_b}/messages", json={"text": "update again"})
    await wait_turns(api, chat_b, 2)

    diff_a_after = (await api.http.get(f"/api/sessions/{chat_a}/diff")).json()
    assert diff_a_after["files"][0]["shared"]["taken_by"] is None
    assert diff_a_after["files"][0]["shared"]["held_back"] is True


async def test_user_edit_alongside_in_place_chat_marks_file_shared_with_you(api: Api) -> None:
    repo = api.ctx.repos.get("repo").path

    # 1. Pre-existing user edit before the chat's turn.
    (repo / "README.md").write_text("user before\n", encoding="utf-8")
    api.provider.script(edit({"README.md": "user before + agent\n"}, reply("Updated.")))
    chat = str((await create(api, mode="in_place", prompt="Edit readme"))["id"])
    await reach(api, chat, "idle")

    diff = (await api.http.get(f"/api/sessions/{chat}/diff")).json()
    readme = {f["path"]: f for f in diff["files"]}["README.md"]
    assert readme["shared"]["held_back"] is True
    assert readme["shared"]["others"] == [{"session_id": None, "title": "You"}]

    # Refused until the user picks this chat.
    refused = await approve(api, chat, {**APPROVE, "files": ["README.md"]})
    assert refused.status_code == 409
    assert refused.json()["code"] == "shared_files_held_back"

    claimed = await api.http.post(
        f"/api/sessions/{chat}/shared-files",
        json={"path": "README.md", "owner_session_id": chat},
    )
    assert claimed.status_code == 200
    assert claimed.json()["files"][0]["shared"]["held_back"] is False

    # 2. User edits the file again after the claim -> invalidated and held back again.
    (repo / "README.md").write_text("user after\n", encoding="utf-8")
    diff2 = (await api.http.get(f"/api/sessions/{chat}/diff")).json()
    readme2 = {f["path"]: f for f in diff2["files"]}["README.md"]
    assert readme2["shared"]["others"] == [{"session_id": None, "title": "You"}]
    assert readme2["shared"]["held_back"] is True

    # Re-claiming allows commit.
    claimed2 = await api.http.post(
        f"/api/sessions/{chat}/shared-files",
        json={"path": "README.md", "owner_session_id": chat},
    )
    assert claimed2.status_code == 200
    ok = await approve(api, chat, {**APPROVE, "files": ["README.md"]})
    assert ok.status_code == 200, ok.text
    assert git(repo, "show", "HEAD:README.md") == "user after\n"


async def test_shell_command_edits_count_the_same_as_direct_edits(api: Api) -> None:
    api.provider.script(
        shell_edit("printf 'shell A\\n' > shared.txt"),
        shell_edit("printf 'shell B\\n' >> shared.txt"),
    )

    chat_a = str((await create(api, mode="in_place", prompt="Shell A"))["id"])
    await reach(api, chat_a, "idle")
    chat_b = str((await create(api, mode="in_place", prompt="Shell B"))["id"])
    await reach(api, chat_b, "idle")

    diff_a = (await api.http.get(f"/api/sessions/{chat_a}/diff")).json()
    diff_b = (await api.http.get(f"/api/sessions/{chat_b}/diff")).json()
    assert diff_a["files"][0]["shared"]["held_back"] is True
    assert [p["session_id"] for p in diff_a["files"][0]["shared"]["others"]] == [chat_b]
    assert diff_b["files"][0]["shared"]["held_back"] is True
    assert [p["session_id"] for p in diff_b["files"][0]["shared"]["others"]] == [chat_a]


async def test_single_chat_multi_turn_and_post_commit_edits_are_not_shared(api: Api) -> None:
    api.provider.script(
        edit({"solo.txt": "turn 1\n"}, reply("One.")),
        edit({"solo.txt": "turn 2\n"}, reply("Two.")),
    )

    chat_a = str((await create(api, mode="in_place", prompt="Solo A"))["id"])
    await reach(api, chat_a, "idle")
    await api.http.post(f"/api/sessions/{chat_a}/messages", json={"text": "again"})
    await wait_turns(api, chat_a, 2)

    diff_a = (await api.http.get(f"/api/sessions/{chat_a}/diff")).json()
    assert diff_a["files"][0]["shared"] is None
    approved = await approve(api, chat_a, {**APPROVE, "files": ["solo.txt"]})
    assert approved.status_code == 200, approved.text

    # After commit, another chat editing solo.txt is NOT shared with Chat A.
    api.provider.script(edit({"solo.txt": "turn 3\n"}, reply("Three.")))
    chat_b = str((await create(api, mode="in_place", prompt="Solo B"))["id"])
    await reach(api, chat_b, "idle")

    diff_b = (await api.http.get(f"/api/sessions/{chat_b}/diff")).json()
    assert diff_b["files"][0]["shared"] is None
    assert await pending_review(api, chat_a) is None


async def test_rewind_asks_and_names_other_chat_or_user_before_undoing_shared_edit(
    api: Api,
) -> None:
    repo = api.ctx.repos.get("repo").path
    api.provider.script(
        edit({"shared.txt": "from A\n", "only_a.txt": "a\n"}, reply("Done A.")),
        edit({"shared.txt": "from B\n"}, reply("Done B.")),
    )

    chat_a = str((await create(api, mode="in_place", prompt="Chat A"))["id"])
    await reach(api, chat_a, "idle")
    chat_b = str((await create(api, mode="in_place", prompt="Chat B"))["id"])
    await reach(api, chat_b, "idle")

    msg_a = await first_user_message(api, chat_a)
    msg_b = await first_user_message(api, chat_b)

    # Preview for Chat A warns about shared.txt naming Chat B, not only_a.txt.
    preview_a = (
        await api.http.get(
            f"/api/sessions/{chat_a}/rewind", params={"message": msg_a, "restore": "code"}
        )
    ).json()
    assert preview_a["can_rewind"] is True
    assert len(preview_a["shared_files"]) == 1
    assert preview_a["shared_files"][0]["path"] == "shared.txt"
    assert [p["session_id"] for p in preview_a["shared_files"][0]["others"]] == [chat_b]

    # Preview for Chat B (whose snapshot was taken AFTER Chat A's edit) does NOT claim
    # restoring to before Chat B's message would undo Chat A's earlier edit.
    preview_b = (
        await api.http.get(
            f"/api/sessions/{chat_b}/rewind", params={"message": msg_b, "restore": "code"}
        )
    ).json()
    assert preview_b["shared_files"] == []

    # Rewind on Chat A without confirm_shared is refused (409 shared_rewind).
    refused = await api.http.post(
        f"/api/sessions/{chat_a}/rewind",
        json={"message": msg_a, "restore": "code"},
    )
    assert refused.status_code == 409
    assert refused.json()["code"] == "shared_rewind"
    assert refused.json()["shared_files"][0]["path"] == "shared.txt"
    assert (repo / "shared.txt").read_text(encoding="utf-8") == "from B\n"

    # With confirm_shared=True, rewind proceeds and restores the files.
    confirmed = await api.http.post(
        f"/api/sessions/{chat_a}/rewind",
        json={"message": msg_a, "restore": "code", "confirm_shared": True},
    )
    assert confirmed.status_code == 200, confirmed.text
    assert not (repo / "shared.txt").exists()
    assert not (repo / "only_a.txt").exists()


async def test_rewind_warns_when_user_edited_file_after_chat_turn(api: Api) -> None:
    repo = api.ctx.repos.get("repo").path
    api.provider.script(edit({"README.md": "agent\n"}, reply("Edited.")))

    chat = str((await create(api, mode="in_place", prompt="Edit readme"))["id"])
    await reach(api, chat, "idle")
    (repo / "README.md").write_text("user tweak\n", encoding="utf-8")
    msg = await first_user_message(api, chat)

    preview = (
        await api.http.get(
            f"/api/sessions/{chat}/rewind", params={"message": msg, "restore": "code"}
        )
    ).json()
    assert preview["shared_files"] == [
        {"path": "README.md", "others": [{"session_id": None, "title": "You"}]}
    ]

    refused = await api.http.post(
        f"/api/sessions/{chat}/rewind", json={"message": msg, "restore": "code"}
    )
    assert refused.status_code == 409
    assert refused.json()["code"] == "shared_rewind"
    assert (repo / "README.md").read_text(encoding="utf-8") == "user tweak\n"

    ok = await api.http.post(
        f"/api/sessions/{chat}/rewind",
        json={"message": msg, "restore": "code", "confirm_shared": True},
    )
    assert ok.status_code == 200, ok.text
    assert (repo / "README.md").read_text(encoding="utf-8") == "hello\n"


async def _has_shared_payload(api: Api, session_id: str, path: str) -> bool:
    review = await pending_review(api, session_id)
    if review is None:
        return False
    return path in review["payload"].get("shared_paths", [])


async def _no_pending_review(api: Api, session_id: str) -> bool:
    return await pending_review(api, session_id) is None
