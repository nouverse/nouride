-- A chat its platform gave another id: a Telegram group that became a supergroup. Written at the platform's word.
-- `known_as` is which of the two ids the chat is filed under here, and `moved_at` when everything kept of it was moved to
-- the new one, at the start after that word. A row stays: a button under an old message is still pressed by the old id.
CREATE TABLE chat_moves (
  platform TEXT NOT NULL,
  from_chat TEXT NOT NULL,
  to_chat TEXT NOT NULL,
  known_as TEXT NOT NULL,
  told_at INTEGER NOT NULL,
  moved_at INTEGER,                               -- null until then
  PRIMARY KEY (platform, from_chat)
) WITHOUT ROWID;
