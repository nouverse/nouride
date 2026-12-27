-- Which app a key of the MCP server was made for, and the name it is listed under. `app` is the card it was connected
-- from on the dashboard, null for a key made on the command line. `name` is null until the app's first call says what it
-- is called. A key from before has the name it was made under (`label`), which its notes are filed under too.
ALTER TABLE mcp_tokens ADD COLUMN app TEXT;
ALTER TABLE mcp_tokens ADD COLUMN name TEXT;
UPDATE mcp_tokens SET name = label;
