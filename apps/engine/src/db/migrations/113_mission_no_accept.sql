-- A mission is done once its checks pass, and the accept it could ask its person for after them is gone. One with no
-- checks has the reviewer, whatever it was started with: with neither, nothing would judge its result. A mission that
-- waits for its accept already goes on waiting for it.
UPDATE missions SET review_on = 1 WHERE checks = '[]' AND status NOT IN ('done', 'failed', 'stopped');
ALTER TABLE missions DROP COLUMN accept;
