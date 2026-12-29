-- What a message of a started mission asks its person: the question or the wait its buttons answer. Answered somewhere
-- else, on the dashboard or in words, that message says so and its buttons go. Null for a draft's own messages.
ALTER TABLE mission_cards ADD COLUMN asks TEXT;
