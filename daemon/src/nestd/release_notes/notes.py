"""Read the notes files, `<version>.md`: the day of the release on the first line, then one
change a line, with or without a leading `- `. Blank lines are skipped.

They are written in `release/notes/` of the checkout, and `make release` copies every one
into the wheel, so a released Nest has the notes of all versions before it.
"""

import logging
import sys
from datetime import date
from pathlib import Path

from pydantic import BaseModel

from nestd.updates.versions import stable

logger = logging.getLogger(__name__)

SUFFIX = ".md"
CHECKOUT = Path(__file__).resolve().parents[4] / "release" / "notes"
# The same files inside a released wheel, which only `make release` puts there.
PACKAGED = Path(__file__).resolve().parent / "versions"
_BULLET = "- "


class NotesError(Exception):
    """A notes file breaks the format."""


class Release(BaseModel):
    version: str
    date: date
    changes: list[str]


def parse(version: str, text: str) -> Release:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if not lines:
        msg = f"the notes of {version} are empty"
        raise NotesError(msg)
    try:
        day = date.fromisoformat(lines[0])
    except ValueError as error:
        msg = f"the notes of {version} must start with the release's day, as 2026-11-30"
        raise NotesError(msg) from error
    changes = [line.removeprefix(_BULLET).strip() for line in lines[1:]]
    changes = [change for change in changes if change]
    if not changes:
        msg = f"the notes of {version} name no change"
        raise NotesError(msg)
    return Release(version=version, date=day, changes=changes)


def default_folder() -> Path:
    return PACKAGED if PACKAGED.is_dir() else CHECKOUT


def load_releases(folder: Path) -> list[Release]:
    """Every version's notes, newest first. A file that cannot be read is left out: the
    notes are never worth a daemon that does not start.
    """
    found: list[tuple[tuple[int, ...], Release]] = []
    try:
        files = sorted(folder.glob(f"*{SUFFIX}"))
    except OSError:
        return []
    for path in files:
        numbers = stable(path.stem)
        if numbers is None:
            continue
        try:
            found.append((numbers, parse(path.stem, path.read_text(encoding="utf-8"))))
        except (OSError, UnicodeDecodeError, NotesError) as error:
            logger.warning("left out the release notes in %s: %s", path.name, error)
    return [release for _, release in sorted(found, key=lambda item: item[0], reverse=True)]


def problems(folder: Path) -> list[str]:
    """What stops a release: a notes file that is not a version's, or cannot be read."""
    found: list[str] = []
    for path in sorted(folder.glob(f"*{SUFFIX}")):
        if stable(path.stem) is None:
            found.append(f"{path.name} is not named after a version")
            continue
        try:
            parse(path.stem, path.read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, NotesError) as error:
            found.append(str(error))
    return found


if __name__ == "__main__":
    # `make release` runs this on `release/notes/` before it builds anything.
    wrong = problems(Path(sys.argv[1]))
    for problem in wrong:
        sys.stderr.write(f"release: {problem}\n")
    raise SystemExit(1 if wrong else 0)
