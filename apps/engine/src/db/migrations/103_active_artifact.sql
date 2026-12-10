-- The active artifact of a conversation: a path in its agent's folder, under `artifacts/`, or none.
ALTER TABLE sessions ADD COLUMN active_artifact TEXT;
