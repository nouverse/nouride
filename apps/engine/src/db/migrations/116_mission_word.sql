-- When a mission ends, or comes to wait on its person, their agent tells them in its own words. Until that turn starts,
-- the mission's row says since when it is owed: the queue it waits in is memory, and a restart would lose it. Null for
-- every mission from before: what happened then was told as it was told then.
ALTER TABLE missions ADD COLUMN word_owed_at INTEGER;
-- What a daemon that starts looks for: none, or a few, however many missions there have been.
CREATE INDEX missions_word_owed ON missions (word_owed_at) WHERE word_owed_at IS NOT NULL;
