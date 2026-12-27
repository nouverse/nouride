-- Which of an agent's conversations an account pinned: what its History of that agent opens with. One row a pin, so an
-- account's go with the account; a conversation's go with the conversation, wherever that is deleted.
CREATE TABLE conversation_pins (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,           -- the agent it is with, whose History it is in
  place INTEGER NOT NULL,           -- the order the account pinned them in, from 1
  PRIMARY KEY (user_id, session_id)
) WITHOUT ROWID;
CREATE INDEX conversation_pins_session ON conversation_pins (session_id);
