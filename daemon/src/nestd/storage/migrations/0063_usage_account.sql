-- Usage by account (B177.8.9): the account a turn ran on. Earlier rows have none, and a local
-- model's never do, so the split by account starts here.
ALTER TABLE turn_usage ADD COLUMN account_id TEXT;
