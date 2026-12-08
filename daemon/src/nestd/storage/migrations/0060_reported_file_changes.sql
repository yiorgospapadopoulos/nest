-- B177.3.1: which chat edited a file comes from what its engine reported (D228 choice 1a).
-- `reported` is 1 when the chat's engine reported editing the path in that turn (an edit or
-- write tool); 0 for a change no engine reported, such as a shell command's. `landed` is 1
-- once the turn's content of the path was committed, so it is not looked for again. A closed
-- or deleted chat's records stay with no chat (`session_id` NULL), so its uncommitted edits
-- still count as someone's, never as the user's. SQLite cannot drop NOT NULL in place.
CREATE TABLE turn_file_changes_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT REFERENCES sessions (id),
    event_id INTEGER NOT NULL,
    folder TEXT NOT NULL,
    path TEXT NOT NULL,
    started_at REAL NOT NULL,
    ended_at REAL NOT NULL,
    before_oid TEXT NOT NULL,
    after_oid TEXT NOT NULL,
    head_commit TEXT NOT NULL DEFAULT '',
    reported INTEGER NOT NULL DEFAULT 0,
    landed INTEGER NOT NULL DEFAULT 0
);
INSERT INTO turn_file_changes_new
    (id, session_id, event_id, folder, path, started_at, ended_at, before_oid, after_oid,
     head_commit)
SELECT id, session_id, event_id, folder, path, started_at, ended_at, before_oid, after_oid,
    head_commit FROM turn_file_changes;
-- Ids go on from where they were: snapshots' `after_change_id` compares with them, and a
-- copy would start again after the highest row left.
DELETE FROM sqlite_sequence WHERE name = 'turn_file_changes_new';
INSERT INTO sqlite_sequence (name, seq)
    SELECT 'turn_file_changes_new', seq FROM sqlite_sequence WHERE name = 'turn_file_changes';
DROP TABLE turn_file_changes;
ALTER TABLE turn_file_changes_new RENAME TO turn_file_changes;
CREATE INDEX turn_file_changes_folder_path ON turn_file_changes (folder, path);
CREATE INDEX turn_file_changes_session_id ON turn_file_changes (session_id);
