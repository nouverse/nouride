-- The keys an app's sessions are saved by from the computers they are on: one for each its command was made for, of one
-- connection, kept by its fingerprint. Gone once that connection is, or once it may save no sessions any more.
CREATE TABLE mcp_session_keys (
  hash TEXT PRIMARY KEY,
  connection TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,                           -- null for one whose command was not run yet
  last_saved_at INTEGER
) WITHOUT ROWID;
CREATE INDEX mcp_session_keys_connection ON mcp_session_keys (connection);
