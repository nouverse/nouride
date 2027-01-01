-- What a fact's line in the vault says beside its words, kept with it in the index: the marks it shares with the facts
-- it is in doubt with, spaced (`7f2a 90bc`), and the last day it was found still true. NULL for most. Read from the
-- files, as every row here is: a reindex fills them again.
ALTER TABLE memory_facts ADD COLUMN doubts TEXT;
ALTER TABLE memory_facts ADD COLUMN still TEXT;
