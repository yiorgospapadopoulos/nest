-- B177.8.1: the chat that started this chat with its start_chat tool (no foreign key: the
-- chat outlives the one that started it). While its report waits to go back to that chat,
-- `pixie_batch` is set, as for a chat a pixie started (B41).
ALTER TABLE sessions ADD COLUMN started_by_session TEXT;
CREATE INDEX sessions_started_by_session ON sessions (started_by_session);
