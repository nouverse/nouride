-- Every message of every chat, whole, as it was said: memory's verbatim archive. The turn log is swept after
-- `session_days` and an episode used to cut a long message to its ends, so the words themselves were kept nowhere for
-- good. Rows go only when a person deletes the conversation or forgets someone.
CREATE TABLE memory_messages (
  id INTEGER PRIMARY KEY,
  chat TEXT NOT NULL,                            -- `<gatewayId>:<chatId>`, the chat it was said in
  gateway TEXT NOT NULL,                         -- the gateway, so a sender id is read as a person again
  kind TEXT NOT NULL,                            -- dm | group
  day TEXT NOT NULL,                             -- YYYY-MM-DD, the install's day it was said on
  at INTEGER NOT NULL,
  sender TEXT NOT NULL,                          -- a person's id on that gateway, or the agent's id
  agent INTEGER NOT NULL DEFAULT 0,              -- 1 when an agent said it
  name TEXT,                                     -- how the platform named a person, when it did
  text TEXT NOT NULL,
  source TEXT NOT NULL UNIQUE,                   -- what wrote it (`turn:<id>:reply`): written twice, kept once
  episode TEXT,                                  -- the episode it was cut into
  cut INTEGER NOT NULL DEFAULT 0                 -- 1 once a cut read it; with no episode, talk no agent was part of
);

CREATE INDEX memory_messages_by_chat ON memory_messages (chat, at);

CREATE INDEX memory_messages_by_episode ON memory_messages (episode);

CREATE INDEX memory_messages_uncut ON memory_messages (chat, at) WHERE cut = 0;

CREATE VIRTUAL TABLE memory_messages_fts USING fts5(
  body,                                          -- the message's words
  roots,                                         -- their Indonesian roots, from `stemmer/`
  content = '',
  contentless_delete = 1,
  tokenize = 'unicode61 remove_diacritics 2'
);
