-- The author's switch of the adverts of Google: one row, which the app asks for before it shows any.
-- Nothing of a reader is here. With no row, as with no table, the adverts are off.
CREATE TABLE adverts (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  state TEXT NOT NULL CHECK (state IN ('on', 'off')),
  changed_at TEXT NOT NULL
);

-- On from the start: whether there are adverts at all is decided by the number of the unit in the app
-- (`AD_SLOT`), and two things to switch on would be one to forget.
INSERT INTO adverts (id, state, changed_at) VALUES (1, 'on', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
