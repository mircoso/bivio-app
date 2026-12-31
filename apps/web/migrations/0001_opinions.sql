-- The opinions of the readers. Nothing is kept of who wrote one but the name they chose: no
-- network address, browser, e-mail or identifier of a device.
CREATE TABLE opinions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('review', 'post', 'reply')),
  -- The post a reply answers.
  parent_id INTEGER REFERENCES opinions (id),
  stars INTEGER CHECK (stars BETWEEN 1 AND 5),
  -- Emptied, with the name, when the contribution is refused or taken down.
  text TEXT NOT NULL,
  name TEXT NOT NULL,
  language TEXT NOT NULL,
  spoiler INTEGER NOT NULL DEFAULT 0 CHECK (spoiler IN (0, 1)),
  -- Nothing is public until it is approved.
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'removed')),
  created_at TEXT NOT NULL,
  CHECK ((kind = 'review') = (stars IS NOT NULL)),
  CHECK ((kind = 'reply') = (parent_id IS NOT NULL))
);

CREATE INDEX opinions_shown ON opinions (status, kind, book_id, id);
CREATE INDEX opinions_replies ON opinions (parent_id, status);
CREATE INDEX opinions_recent ON opinions (created_at);
