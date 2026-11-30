"""B175: the notes files a release ships, and when an install counts as updated."""

from datetime import UTC, date, datetime
from pathlib import Path

import pytest

from nestd.release_notes.arrival import arrival, note_arrival
from nestd.release_notes.notes import CHECKOUT, NotesError, load_releases, parse, problems
from nestd.updates.app import AppState, save_state

NOW = datetime(2026, 11, 30, 9, 0, tzinfo=UTC)


def test_a_notes_file_is_its_day_then_one_change_a_line() -> None:
    release = parse("0.3.0", "2026-11-29\n\n- Pin a chat.\nThe Board groups by project.\n")

    assert release.date == date(2026, 11, 29)
    assert release.changes == ["Pin a chat.", "The Board groups by project."]


@pytest.mark.parametrize("text", ["", "Pin a chat.\n", "2026-11-29\n\n"])
def test_notes_without_a_day_or_a_change_are_refused(text: str) -> None:
    with pytest.raises(NotesError):
        parse("0.3.0", text)


def test_every_notes_file_of_this_checkout_can_be_read() -> None:
    assert problems(CHECKOUT) == []
    assert load_releases(CHECKOUT)


def test_releases_come_newest_first_and_a_broken_file_is_left_out(tmp_path: Path) -> None:
    for version in ("0.9.0", "0.10.0", "0.2.1"):
        (tmp_path / f"{version}.md").write_text("2026-11-29\nA change.\n", encoding="utf-8")
    (tmp_path / "0.11.0.md").write_text("No day here.\n", encoding="utf-8")

    assert [release.version for release in load_releases(tmp_path)] == ["0.10.0", "0.9.0", "0.2.1"]
    assert len(problems(tmp_path)) == 1


def _install(tmp_path: Path, previous: str | None) -> Path:
    daemon_dir = tmp_path / "daemon"
    (daemon_dir / "0.3.0").mkdir(parents=True)
    save_state(daemon_dir, AppState(previous=previous))
    return daemon_dir


def test_the_first_start_after_an_update_is_noted_once(tmp_path: Path) -> None:
    daemon_dir = _install(tmp_path, previous="0.2.1")

    note_arrival(daemon_dir, "0.3.0", NOW)
    note_arrival(daemon_dir, "0.3.0", NOW.replace(hour=17))

    assert arrival(daemon_dir, "0.3.0") == NOW


@pytest.mark.parametrize("previous", [None, "0.4.0"])
def test_a_new_install_or_an_undo_is_no_update(tmp_path: Path, previous: str | None) -> None:
    daemon_dir = _install(tmp_path, previous)

    note_arrival(daemon_dir, "0.3.0", NOW)

    assert arrival(daemon_dir, "0.3.0") is None
