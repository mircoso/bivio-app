/**
 * The genres a book may declare. A new one is one entry here and its name, under `genre.<id>`, in
 * every language of the interface. Books say which of these they are; the order is the one they are
 * listed in.
 */
export const GENRES = [
  'fantasy',
  'fairy-tale',
  'adventure',
  'mystery',
  'magic-school',
  'everyday-life',
  'science-fiction',
  'historical',
  'humour',
] as const;

export type Genre = (typeof GENRES)[number];
