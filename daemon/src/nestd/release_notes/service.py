"""The notes as a device sees them: every version's, and what is news on that device.

The running version's notes are news on a device that was there when the update to it
came: they show once after the update, and their row in Settings says "New" until the
device has listed it. What a device has seen is kept in the `feature_seen` table of the
Features page, which B177.8.9 removed, so an update that brings this changes no table and
can still be undone (D209).
"""

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel

from nestd.auth.models import Device
from nestd.clock import Clock
from nestd.release_notes.notes import Release
from nestd.storage.db import Database

# Where a device saw the notes: the note shown once after an update, or the list in Settings.
type Place = Literal["note", "list"]


def _seen_id(place: Place, version: str) -> str:
    return f"release-notes:{place}:{version}"


class ReleaseView(BaseModel):
    version: str
    date: date
    changes: list[str]
    new: bool


class ReleaseNotesView(BaseModel):
    # Newest first.
    releases: list[ReleaseView]
    # The version whose notes this device shows once now, if any.
    after_update: str | None


class ReleaseNotes:
    def __init__(
        self,
        db: Database,
        clock: Clock,
        releases: list[Release],
        running: str,
        arrived: datetime | None,
    ) -> None:
        """`arrived` is when the update to `running` came, None when none did."""
        self._db = db
        self._clock = clock
        self._releases = releases
        self._running = running
        self._arrived = arrived

    def _is_news(self, device: Device) -> bool:
        return (
            self._arrived is not None
            and device.created_at <= self._arrived
            and any(release.version == self._running for release in self._releases)
        )

    async def _seen(self, device_id: str) -> set[str]:
        ids = (_seen_id("note", self._running), _seen_id("list", self._running))
        rows = await self._db.fetch_all(
            "SELECT feature_id FROM feature_seen WHERE device_id = ? AND feature_id IN (?, ?)",
            (device_id, *ids),
        )
        return {row["feature_id"] for row in rows}

    async def view(self, device: Device) -> ReleaseNotesView:
        news = self._is_news(device)
        seen = await self._seen(device.id) if news else set[str]()
        listed = _seen_id("list", self._running) in seen
        return ReleaseNotesView(
            releases=[
                ReleaseView(
                    version=release.version,
                    date=release.date,
                    changes=release.changes,
                    new=news and not listed and release.version == self._running,
                )
                for release in self._releases
            ],
            after_update=self._running
            if news and _seen_id("note", self._running) not in seen
            else None,
        )

    async def mark_seen(self, device: Device, version: str, place: Place) -> ReleaseNotesView:
        """The device saw `version`'s notes in `place`. Only the running version's are ever
        news, so any other is ignored.
        """
        if version == self._running:
            await self._db.execute(
                "INSERT INTO feature_seen (device_id, feature_id, first_shown_at)"
                " VALUES (?, ?, ?) ON CONFLICT (device_id, feature_id) DO NOTHING",
                (device.id, _seen_id(place, version), self._clock.now().isoformat()),
            )
        return await self.view(device)
