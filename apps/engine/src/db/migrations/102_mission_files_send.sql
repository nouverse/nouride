-- A mission's result files, each with whether its chat is sent it: every one is on the mission's page, and only those
-- its agent marks go to the chat. Kept before as a list of paths, all of them sent, so each is read as sent.
UPDATE missions
SET files = (SELECT json_group_array(json_object('path', value, 'send', json('true'))) FROM json_each(missions.files))
WHERE json_valid(files) AND json_type(files, '$[0]') = 'text';
