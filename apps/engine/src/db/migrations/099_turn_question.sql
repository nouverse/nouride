-- The question with choices a turn asked (`ask_choice`), as JSON: its words and its choices. The dashboard and the CLI
-- read a turn's answer from its record and a sent message from nowhere, so the question a chat app drew with buttons
-- was in no conversation of the dashboard's: it showed only what the agent said after it.
ALTER TABLE turn_records ADD COLUMN question TEXT;
