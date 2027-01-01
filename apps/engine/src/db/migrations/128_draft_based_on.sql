-- What a waiting draft was written from: a hash of each skill file it would overwrite or archive, by name. An approval
-- that finds one changed since is refused rather than taking the newer lines out. NULL, as for every draft from before,
-- is not compared.
ALTER TABLE skill_drafts ADD COLUMN based_on TEXT;
