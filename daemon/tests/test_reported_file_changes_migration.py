"""B177.3.1: rebuilding `turn_file_changes` keeps its ids going on, as snapshots compare
their `after_change_id` with them.
"""

from pathlib import Path

from nestd.storage.db import Database
from nestd.storage.migrations import PACKAGED

MIGRATION = "0060_reported_file_changes.sql"
ROW = (
    "INSERT INTO turn_file_changes (session_id, event_id, folder, path, started_at, ended_at,"
    " before_oid, after_oid) VALUES ('s1', 1, '/repo', 'notes.md', 0, 0, 'a', 'b')"
)


def _before(directory: Path) -> Path:
    directory.mkdir()
    for entry in PACKAGED.iterdir():
        if entry.name.endswith(".sql") and entry.name < MIGRATION:
            (directory / entry.name).write_text(entry.read_text(encoding="utf-8"))
    return directory


def _value(name: str, kind: str) -> str | int:
    if name == "mode":
        return "in_place"
    return 0 if kind.upper() in {"INTEGER", "REAL"} else "x"


async def _chat(db: Database) -> None:
    """A chat row `s1`, with only its required columns."""
    columns = await db.fetch_all("PRAGMA table_info(sessions)")
    required = [
        c for c in columns if c["notnull"] and c["dflt_value"] is None and c["name"] != "id"
    ]
    names = ", ".join(["id", *(c["name"] for c in required)])
    marks = ", ".join("?" for _ in range(len(required) + 1))
    values = ["s1", *(_value(c["name"], c["type"]) for c in required)]
    await db.execute(f"INSERT INTO sessions ({names}) VALUES ({marks})", tuple(values))  # noqa: S608


async def test_new_records_never_reuse_the_id_of_a_deleted_one(tmp_path: Path) -> None:
    path = tmp_path / "nest.db"
    old = await Database.open(path, _before(tmp_path / "old"))
    await _chat(old)
    for _ in range(3):
        await old.execute(ROW)
    # A rewind took back the newest record.
    await old.execute("DELETE FROM turn_file_changes WHERE id = 3")
    await old.close()

    db = await Database.open(path)
    try:
        await db.execute(ROW)
        rows = await db.fetch_all("SELECT id FROM turn_file_changes ORDER BY id")
    finally:
        await db.close()
    assert [row["id"] for row in rows] == [1, 2, 4]
