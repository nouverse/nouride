-- An app that signs in by itself (OAuth 2.1 on `/mcp`). It says first who it is, which anybody may: `allowed_at` is when
-- an admin first let it in, and one nobody let in is forgotten after a while.
CREATE TABLE mcp_clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,                             -- as it calls itself; empty where it said nothing
  redirects TEXT NOT NULL,                        -- a JSON list: where a person may be sent back to
  created_at INTEGER NOT NULL,
  allowed_at INTEGER
);

-- Its connection stands among the others and is held to the same, with no key anybody was shown: `client_id` is the app
-- that signed in to it, null while it waits for one. What renews its keys is kept as two fingerprints: the half that
-- stays the same for as long as the app is signed in, and the whole, which is new each time.
ALTER TABLE mcp_tokens ADD COLUMN signs_in INTEGER NOT NULL DEFAULT 0;
ALTER TABLE mcp_tokens ADD COLUMN client_id TEXT;
ALTER TABLE mcp_tokens ADD COLUMN refresh_family TEXT;
ALTER TABLE mcp_tokens ADD COLUMN refresh_hash TEXT;

-- The short keys it holds, by their fingerprints: one that was renewed is good to its own end.
CREATE TABLE mcp_access (
  hash TEXT PRIMARY KEY,
  connection TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX mcp_access_connection ON mcp_access (connection);
