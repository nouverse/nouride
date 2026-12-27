-- The connected app a mission was drafted for, by its name: work the app asked an agent for, or drafted itself. Its
-- person reads the draft in their own chat, where they asked for nothing. NULL for every other mission.
ALTER TABLE missions ADD COLUMN by_app TEXT;
