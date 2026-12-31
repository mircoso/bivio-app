-- The last code of the authenticator app that signed in to the moderation page: neither it nor an
-- earlier one is good again. One row; the code itself is not kept, only which half minute it is of.
CREATE TABLE moderation_codes (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  -- Half minutes since 1970.
  step INTEGER NOT NULL
);
