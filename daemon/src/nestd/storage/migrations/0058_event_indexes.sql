-- B177.0.2: a session's newest event of one type, and the newest of each session, are
-- read from this index instead of scanning every event. `events_session_id` already
-- serves (session_id, id), as `id` is the rowid every index ends with.
CREATE INDEX events_type_session ON events (type, session_id, id);
