-- An answer about somebody belongs to the account that first writes under the name it was given to: a username or a phone
-- number, which a platform gives to somebody else once it is let go. `known_as` is that name. It equals `sender_id` until
-- somebody has written under it, and stands beside their account's own id from then on. NULL where the answer was given
-- to an account, and once another account writes under the name, which stands for that one since. `known_before` is every
-- other name the answer was given to or was found by, comma-separated: a list of names sent again counts them as answered.
ALTER TABLE sender_access ADD COLUMN known_as TEXT;
ALTER TABLE sender_access ADD COLUMN known_before TEXT;
CREATE INDEX idx_sender_access_known_as ON sender_access(gateway_id, known_as) WHERE known_as IS NOT NULL;

-- Which accounts were told no while a yes waited under a name on that connection, and when last: where the name turns out
-- to be one of theirs, the later no stands. `not_for` (129) kept this on each yes, and is read no more.
CREATE TABLE access_told_no (
  gateway_id TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (gateway_id, sender_id)
) WITHOUT ROWID;
