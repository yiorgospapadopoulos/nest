"""B175: every version's notes, shown once per device after an update."""

from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest

from nestd.release_notes.notes import Release
from nestd.release_notes.service import ReleaseNotes
from tests.api_client import Api, running_api
from tests.fakes import FakeClock, FakeSecretStore
from tests.test_api_push import pair_phone

NOW = datetime(2026, 11, 30, 12, 0, tzinfo=UTC)
RELEASES = [
    Release(version="0.3.0", date=date(2026, 11, 29), changes=["Pin a chat.", "Group the Board."]),
    Release(version="0.2.1", date=date(2026, 11, 24), changes=["A fix."]),
]


@pytest.fixture
async def api(tmp_path: Path, clock: FakeClock, secrets: FakeSecretStore) -> AsyncIterator[Api]:
    clock.current = NOW
    async with running_api(tmp_path, clock, secrets) as running:
        yield running


def serve(api: Api, clock: FakeClock, arrived: datetime | None, running: str = "0.3.0") -> None:
    api.ctx.release_notes = ReleaseNotes(api.ctx.db, clock, RELEASES, running, arrived)


async def notes(api: Api, headers: dict[str, str] | None = None) -> dict[str, Any]:
    response = await api.http.get("/api/release-notes", headers=headers)
    assert response.status_code == 200
    return response.json()


async def seen(api: Api, place: str, headers: dict[str, str] | None = None) -> dict[str, Any]:
    body = {"version": "0.3.0", "place": place}
    response = await api.http.post("/api/release-notes/seen", json=body, headers=headers)
    assert response.status_code == 200
    return response.json()


async def test_release_notes_routes_require_a_device_token(api: Api) -> None:
    wrong = {"Authorization": "Bearer wrong"}

    listed = await api.http.get("/api/release-notes", headers=wrong)
    marked = await api.http.post(
        "/api/release-notes/seen", json={"version": "0.3.0", "place": "note"}, headers=wrong
    )

    assert (listed.status_code, marked.status_code) == (401, 401)


async def test_the_notes_show_once_after_an_update_on_each_device(
    api: Api, clock: FakeClock
) -> None:
    phone = await pair_phone(api)
    serve(api, clock, arrived=NOW + timedelta(hours=1))

    first = await notes(api)
    after_done = await seen(api, "note")

    assert first["after_update"] == "0.3.0"
    assert first["releases"][0] == {
        "version": "0.3.0",
        "date": "2026-11-29",
        "changes": ["Pin a chat.", "Group the Board."],
        "new": True,
    }
    assert [release["version"] for release in first["releases"]] == ["0.3.0", "0.2.1"]
    assert after_done["after_update"] is None
    assert (await notes(api))["after_update"] is None
    # The phone has not shown them yet, and closing the Mac's note leaves its "New" row.
    assert (await notes(api, phone))["after_update"] == "0.3.0"
    assert after_done["releases"][0]["new"] is True


async def test_the_row_is_new_until_the_device_lists_it(api: Api, clock: FakeClock) -> None:
    serve(api, clock, arrived=NOW + timedelta(hours=1))

    listed = await seen(api, "list")

    assert [release["new"] for release in listed["releases"]] == [False, False]
    assert listed["after_update"] == "0.3.0"


async def test_a_new_install_shows_no_note(api: Api, clock: FakeClock) -> None:
    serve(api, clock, arrived=None)

    body = await notes(api)

    assert body["after_update"] is None
    assert [release["new"] for release in body["releases"]] == [False, False]


async def test_a_device_paired_after_the_update_shows_no_note(api: Api, clock: FakeClock) -> None:
    serve(api, clock, arrived=NOW + timedelta(hours=1))
    clock.current = NOW + timedelta(days=3)
    phone = await pair_phone(api)

    assert (await notes(api, phone))["after_update"] is None


async def test_a_version_without_notes_shows_no_note(api: Api, clock: FakeClock) -> None:
    serve(api, clock, arrived=NOW + timedelta(hours=1), running="0.3.1")

    assert (await notes(api))["after_update"] is None
