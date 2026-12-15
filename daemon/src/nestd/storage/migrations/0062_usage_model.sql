-- Usage by model (B177.8.9): the model that answered, as the engine names it, or a local
-- model's own name. Earlier rows have none, so the split by model starts here. From here on
-- a local model's turns are kept too, under the provider 'local'.
ALTER TABLE turn_usage ADD COLUMN model TEXT;
