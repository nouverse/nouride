-- What a message answers, beside its own words: a JSON list of {id, name, text}, a copy from when it was said. A turn's
-- question held the quote in front until now, so a conversation was named and listed by the message its person had
-- answered. Null for every row from before, and for a message that is no reply.
ALTER TABLE chat_messages ADD COLUMN quoted TEXT;
ALTER TABLE turn_records ADD COLUMN quoted TEXT;
