-- The dashboard account a connected app acts by, as People writes one (`web:…`): its person's, when an admin connected it,
-- changed it or set it up again. It has no part in any other of theirs, so once that account is gone the app does nothing.
-- Null where they had none then, and for every connection from before: its next call holds it to the one they have, if any.
ALTER TABLE mcp_tokens ADD COLUMN account TEXT;
