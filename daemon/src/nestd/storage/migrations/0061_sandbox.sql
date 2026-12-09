-- B177.2: whether a chat's commands run in its engine's own sandbox. Chats from before keep
-- running as they did (0). A pixie's NULL follows the `[agents] sandbox` setting.
ALTER TABLE sessions ADD COLUMN sandbox INTEGER NOT NULL DEFAULT 0;
ALTER TABLE pixies ADD COLUMN sandbox INTEGER;
