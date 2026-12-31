-- What the author has decided of a book from the moderation page. A book nobody has decided anything
-- of has no row, and is as the folder it is built from says: one of `stories` is for everyone, one of
-- `drafts` waits. An id is not to be used again for another book: it would find this row.
CREATE TABLE books (
  id TEXT PRIMARY KEY,
  state TEXT NOT NULL CHECK (state IN ('public', 'waiting')),
  -- 1 once it has been withdrawn while it was part of the app: the apps that still have it in their
  -- list are told to leave it out, wherever its folder has gone since.
  shipped INTEGER NOT NULL DEFAULT 0 CHECK (shipped IN (0, 1)),
  changed_at TEXT NOT NULL
) WITHOUT ROWID;
