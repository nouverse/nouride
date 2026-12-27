-- A room may be a topic of another: one subject taken out of a room that holds many, with its own history, so its agents
-- read that subject and not the whole room. It names the room it was made in; null for a room that is no topic, as
-- every room was. Its tag is a word the person files it under, and `done_at` when they marked it as done.
ALTER TABLE chat_rooms ADD COLUMN topic_of TEXT;
ALTER TABLE chat_rooms ADD COLUMN tag TEXT;
ALTER TABLE chat_rooms ADD COLUMN done_at INTEGER;

-- What was pinned in a room. The words are kept here and not looked up, since a pin outlives the message: what was said
-- goes after the retention window, and what somebody pinned is what they wanted kept.
CREATE TABLE room_pins (
  gateway_id TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  message_id TEXT NOT NULL,         -- a person's message, or the turn an agent said it in
  agent_id TEXT,                    -- the agent that said it; null for a person
  name TEXT,                        -- the person that said it, as the chat had them; null for an agent
  text TEXT NOT NULL,
  said_at INTEGER NOT NULL,
  place INTEGER NOT NULL,           -- the order they were pinned in, from 1
  PRIMARY KEY (gateway_id, chat_id, message_id)
) WITHOUT ROWID;
