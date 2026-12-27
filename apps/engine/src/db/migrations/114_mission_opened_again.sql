-- A mission that has ended can be opened again by a person. Until its first turn then is queued, its row says who opened
-- it and how it had ended: that turn is told so, and one paused while it waits for its slot goes back to waiting for it.
ALTER TABLE missions ADD COLUMN opened_again TEXT;
