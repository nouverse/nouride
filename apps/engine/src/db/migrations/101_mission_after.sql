-- The mission a mission starts after, where it was told to follow one: started, it is queued until that one ends
-- done, and asks its person when that one fails or is stopped. Empty for every mission that follows none. Only added:
-- no row changes.
ALTER TABLE missions ADD COLUMN after_id TEXT;
