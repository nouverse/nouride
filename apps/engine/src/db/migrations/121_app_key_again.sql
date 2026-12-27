-- A connection set up again gets a new key. It waits in `next_hash` and takes the old one's place at its first use, so an
-- app goes on with the key it has until the new one is in it. `lasts_days` is how long the connection was given, for it to
-- be given as long again; null for one that never ends.
ALTER TABLE mcp_tokens ADD COLUMN next_hash TEXT;
ALTER TABLE mcp_tokens ADD COLUMN lasts_days INTEGER;
UPDATE mcp_tokens SET lasts_days = max(1, CAST(round((expires_at - created_at) / 86400000.0) AS INTEGER)) WHERE expires_at IS NOT NULL;
