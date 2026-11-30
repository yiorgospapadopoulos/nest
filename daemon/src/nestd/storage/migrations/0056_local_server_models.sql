-- B174: a saved server shows how many of its models are added ("2 of 14"); the count is
-- what it listed when last read. Null for a server saved before this.
ALTER TABLE local_servers ADD COLUMN models_served INTEGER;
