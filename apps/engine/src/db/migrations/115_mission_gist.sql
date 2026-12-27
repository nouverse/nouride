-- What a mission is about, told to its person in their own language by the agent that drafted it: what its notice says in
-- place of the goal, which is an instruction and in English. Null for every mission from before, and where no agent told it.
ALTER TABLE missions ADD COLUMN gist TEXT;
