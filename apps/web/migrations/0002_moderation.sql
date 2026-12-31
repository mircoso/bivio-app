-- The attempts to sign in to the moderation page that failed, to limit them: they are taken out ten
-- minutes later, at the first attempt after that. No network address is kept: each source is a
-- digest made with the moderation key, which is not in the database.
CREATE TABLE moderation_attempts (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,
  -- The wider network of the source, where there is one to count too.
  wider TEXT,
  -- In milliseconds.
  at INTEGER NOT NULL
);

CREATE INDEX moderation_attempts_recent ON moderation_attempts (at);
