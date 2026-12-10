"""Which named paths are there and what a click may do: only home is in reach, links are
followed first, and nothing that could run is ever opened (B177.8.11)."""

import os
from collections.abc import AsyncIterator
from pathlib import Path

import pytest

from nestd.sessions.places import MAX_PATHS, Place, find_places
from tests.api_client import Api, running_api
from tests.fakes import FakeClock, FakeSecretStore
from tests.git_support import init_repo


@pytest.fixture
def home(tmp_path: Path) -> Path:
    home = tmp_path / "home"
    chat = home / "My projects" / "demo"
    (chat / "src").mkdir(parents=True)
    (chat / "src" / "app.ts").write_text("x")
    (chat / "run.command").write_text("echo hi")
    (chat / "Demo.app" / "Contents").mkdir(parents=True)
    (chat / "Plugin" / "Contents").mkdir(parents=True)
    (home / "notes").mkdir()
    (home / "notes" / "day one.md").write_text("x")
    (home / "notes" / "go.sh").write_text("echo hi")
    (tmp_path / "outside").mkdir()
    (tmp_path / "outside" / "key.txt").write_text("no")
    (chat / "away").symlink_to(tmp_path / "outside")
    (chat / "key.txt").symlink_to(tmp_path / "outside" / "key.txt")
    (home / "docs").symlink_to(chat / "Demo.app")
    return home


def find(home: Path, path: str) -> Place | None:
    return find_places([path], home / "My projects" / "demo", home).places.get(path)


@pytest.mark.parametrize(
    ("path", "opens", "folder"),
    [
        ("src/app.ts", "viewer", False),
        ("./src/../src/app.ts", "viewer", False),
        ("~/My projects/demo/src/app.ts", "viewer", False),
        ("run.command", "viewer", False),
        ("src", "folder", True),
        ("src/", "folder", True),
        ("~/notes", "folder", True),
        ("~/", "folder", True),
        ("../../notes", "folder", True),
        ("~/notes/day one.md", "reveal", False),
        # A script outside the chat's folder is shown, and an app anywhere is never opened,
        # also through a link with a harmless name.
        ("~/notes/go.sh", "reveal", False),
        ("Demo.app", "reveal", True),
        ("Plugin", "reveal", True),
        ("~/docs", "reveal", True),
    ],
)
def test_what_a_click_does_in_the_home_folder(
    home: Path, path: str, opens: str, folder: bool
) -> None:
    place = find(home, path)

    assert place is not None
    assert (place.opens, place.folder, place.reveal) == (opens, folder, True)


@pytest.mark.parametrize("path", ["away", "away/key.txt", "key.txt", "../../../outside", "/"])
def test_a_path_that_leads_out_of_home_can_only_be_copied(home: Path, path: str) -> None:
    place = find(home, path)

    assert place is not None
    assert (place.opens, place.reveal) == ("copy", False)


@pytest.mark.parametrize(
    "path",
    ["and/or", "gone.md", "~/gone", "~root/x", "src/app.ts/x", "src/app.ts/", "a\0b"],
)
def test_what_is_not_there_is_left_out(home: Path, path: str) -> None:
    assert find(home, path) is None


@pytest.mark.parametrize(
    "path",
    [
        "/net/example.com/x",
        "/Network/Servers/x",
        "/NET/example.com",
        "/opt/../net/example.com",
        "/System/Volumes/Data/net/example.com",
        "/.nofollow/net/example.com",
        # A link in the chat's folder, and one that leads to `/` as macOS's own disk does.
        "far/x",
        "disk/net/example.com",
    ],
)
def test_another_computers_disk_is_never_looked_for(
    home: Path, path: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    chat = home / "My projects" / "demo"
    (chat / "far").symlink_to("/net/example.com")
    (chat / "disk").symlink_to("/")
    resolved: list[Path] = []
    monkeypatch.setattr(Path, "resolve", lambda self, strict=False: resolved.append(self) or self)  # pyright: ignore[reportUnknownLambdaType, reportUnknownArgumentType]
    read = watch_links(monkeypatch)
    assert find(home, path) is None
    assert resolved == []
    network = ("/net", "/.nofollow", "/system/volumes/data/net")
    assert [name for name in read if name.lower().startswith(network)] == []


def watch_links(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    read: list[str] = []
    readlink = os.readlink

    def watched(path: str) -> str:
        read.append(str(path))
        return readlink(path)

    monkeypatch.setattr(os, "readlink", watched)
    return read


def test_a_path_hundreds_of_names_deep_costs_little(
    home: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    chat = home / "My projects" / "demo"
    (chat / "round").symlink_to("round/src")
    read = watch_links(monkeypatch)

    assert find(home, "a/" * 500) is None
    assert len(read) == len((chat / "a").parts) - 1
    assert find(home, "src/../" * 140) is None
    assert find(home, "round/x") is None
    assert len(read) < 500


def test_the_copied_path_is_full_and_as_named(home: Path) -> None:
    named = {path: find(home, path) for path in ("src/", "~/notes", "../../notes", "key.txt")}
    chat = home / "My projects" / "demo"

    assert {path: place and place.path for path, place in named.items()} == {
        "src/": str(chat / "src"),
        "~/notes": str(home / "notes"),
        "../../notes": str((home / "notes").resolve()),
        "key.txt": str(chat / "key.txt"),
    }


def test_a_sent_file_opens_in_the_viewer(home: Path, tmp_path: Path) -> None:
    sent = tmp_path / "attachments"
    sent.mkdir()
    (sent / "shot.png").write_bytes(b"png")
    path = str(sent / "shot.png")

    place = find_places([path], home, home, (sent,)).places[path]

    assert (place.opens, place.reveal) == ("viewer", False)


@pytest.fixture
async def api(
    tmp_path: Path,
    home: Path,
    clock: FakeClock,
    secrets: FakeSecretStore,
    monkeypatch: pytest.MonkeyPatch,
) -> AsyncIterator[Api]:
    monkeypatch.setattr(Path, "home", lambda: home)
    async with running_api(tmp_path, clock, secrets) as running:
        await running.http.post("/api/repos", json={"path": str(init_repo(home / "repo"))})
        yield running


async def test_only_a_paired_device_learns_what_is_there_and_the_chat_never_does(
    api: Api, home: Path
) -> None:
    created = await api.http.post(
        "/api/sessions", json={"repo": "repo", "prompt": "Do it", "mode": "in_place"}
    )
    session = created.json()["id"]
    url = f"/api/sessions/{session}/places"
    (home / "repo" / "a.md").write_text("x")

    found = await api.http.post(url, json={"paths": ["a.md", "~/notes", "and/or"]})
    stranger = await api.http.post(
        url, json={"paths": ["a.md"]}, headers={"Authorization": "Bearer nobody"}
    )
    many = await api.http.post(url, json={"paths": ["a.md"] * (MAX_PATHS + 1)})
    events = (await api.http.get(f"/api/sessions/{session}/events")).text

    assert found.status_code == 200
    assert {path: place["opens"] for path, place in found.json()["places"].items()} == {
        "a.md": "viewer",
        "~/notes": "folder",
    }
    assert stranger.status_code == 401
    assert many.status_code == 422
    assert "a.md" not in events
    assert "notes" not in events
