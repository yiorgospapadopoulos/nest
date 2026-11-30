"""When this install came to the version it runs by an update, in
`<data>/daemon/<version>/arrived`.

A released daemon writes it the first time it starts after an update, so the daemon that
did the update need not know of it. A new install has none: its notes are not news.
"""

import logging
from datetime import datetime
from pathlib import Path

from nestd.updates.app import read_state
from nestd.updates.state import write_atomically
from nestd.updates.versions import is_newer

logger = logging.getLogger(__name__)

ARRIVED_NAME = "arrived"


def note_arrival(daemon_dir: Path, version: str, now: datetime) -> None:
    """Called as a released daemon starts. Best effort: a start never fails over it."""
    folder = daemon_dir / version
    marker = folder / ARRIVED_NAME
    previous = read_state(daemon_dir).previous
    if not folder.is_dir() or marker.exists() or previous is None:
        return
    if not is_newer(version, previous):
        return
    try:
        write_atomically(marker, now.isoformat())
    except OSError:
        logger.warning("could not note the update to %s", version)


def arrival(daemon_dir: Path, version: str) -> datetime | None:
    """When the update to `version` first started here; None when it came by no update."""
    try:
        text = (daemon_dir / version / ARRIVED_NAME).read_text(encoding="utf-8")
        return datetime.fromisoformat(text.strip())
    except (OSError, ValueError):
        return None
