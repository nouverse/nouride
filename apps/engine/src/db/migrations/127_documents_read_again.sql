-- Pages and texts kept for reference are read once more at the next sync. The reader before this began a saved page with
-- rows of dashes, ran the cells of a table into each other, and lost the last sign of a heading such as `# C#`. A document
-- is read again when its file's time moves, and this is the time of no file. The files stay as they are.
UPDATE knowledge_documents SET mtime = 0 WHERE lower(substr(path, -3)) = '.md' OR lower(substr(path, -9)) = '.markdown'
  OR lower(substr(path, -4)) IN ('.txt', '.htm') OR lower(substr(path, -5)) IN ('.text', '.html');
