-- The messages a draft has in its chat. A draft waits as long as its person likes, through a restart or an update: which
-- messages are its own is kept here, so that they are rewritten when it changes, and lose their buttons once it is
-- started or dropped. The rows go then, and with the mission.
CREATE TABLE mission_cards (
  mission_id TEXT NOT NULL REFERENCES missions(id) ON DELETE CASCADE,
  gateway_id TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  buttons INTEGER NOT NULL,         -- 1: the draft's buttons are under it
  whole INTEGER NOT NULL            -- 1: it is all that was sent; 0: the last of several parts
);
CREATE INDEX mission_cards_mission ON mission_cards (mission_id);
