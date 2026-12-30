-- A yes kept under an id as somebody typed it let nobody in until it was read again as messages carry it. `not_for` is
-- who was told no on that connection in between, a JSON list of ids: where one of them turns out to be who the yes was
-- for, the later no stands. NULL for every yes that let its person in from the start.
ALTER TABLE sender_access ADD COLUMN not_for TEXT;
