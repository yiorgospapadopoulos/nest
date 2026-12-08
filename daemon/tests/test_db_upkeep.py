from datetime import timedelta

from nestd.events import types
from nestd.storage.db import Database
from nestd.storage.upkeep import DatabaseUpkeep
from tests.fakes import FakeClock


async def _insert(db: Database, event_type: str, ts: str, session_id: str | None) -> None:
    await db.execute(
        "INSERT INTO events (type, ts, session_id, payload) VALUES (?, ?, ?, '{}')",
        (event_type, ts, session_id),
    )


async def test_old_global_events_go_and_everything_else_stays(
    db: Database, clock: FakeClock
) -> None:
    old = (clock.now() - timedelta(days=31)).isoformat()
    recent = (clock.now() - timedelta(days=29)).isoformat()
    await _insert(db, "git.changed", old, None)
    await _insert(db, "git.changed", old, None)
    await _insert(db, types.USAGE_WARNING, old, None)
    await _insert(db, "session.message", old, "chat")
    await _insert(db, "git.changed", recent, None)

    removed = await DatabaseUpkeep(db, clock, batch=1).run_once()

    rows = await db.fetch_all("SELECT type, session_id FROM events ORDER BY id")
    assert removed == 2
    assert [(row["type"], row["session_id"]) for row in rows] == [
        (types.USAGE_WARNING, None),
        ("session.message", "chat"),
        ("git.changed", None),
    ]
