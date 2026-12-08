-- Per-turn file changes and per-file shared-edit claims for in-place chats (B177.3).
-- Records every path a chat's turn changed between its start snapshot and end snapshot,
-- with the turn's timestamps and blob OIDs, so Nest can detect overlapping edits by
-- another chat or by the user and hold shared files back until the user picks a chat.
CREATE TABLE turn_file_changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions (id),
    event_id INTEGER NOT NULL,
    folder TEXT NOT NULL,
    path TEXT NOT NULL,
    started_at REAL NOT NULL,
    ended_at REAL NOT NULL,
    before_oid TEXT NOT NULL,
    after_oid TEXT NOT NULL,
    head_commit TEXT NOT NULL DEFAULT ''
);
CREATE INDEX turn_file_changes_folder_path ON turn_file_changes (folder, path);
CREATE INDEX turn_file_changes_session_id ON turn_file_changes (session_id);

-- Which chat the user picked to take a held-back shared file in an in-place folder (B177.3).
-- Tied to the file's content OID and HEAD commit so any later edit invalidates the claim.
CREATE TABLE shared_file_claims (
    folder TEXT NOT NULL,
    path TEXT NOT NULL,
    session_id TEXT NOT NULL REFERENCES sessions (id),
    content_oid TEXT NOT NULL,
    head_commit TEXT NOT NULL DEFAULT '',
    claimed_at REAL NOT NULL,
    PRIMARY KEY (folder, path)
);
CREATE INDEX shared_file_claims_session_id ON shared_file_claims (session_id);

-- High-water mark of turn_file_changes.id when the snapshot was taken, so rewind
-- conflict checks never confuse earlier turns with later ones on equal timestamps.
ALTER TABLE file_snapshots ADD COLUMN after_change_id INTEGER NOT NULL DEFAULT 0;
