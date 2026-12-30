/** Where games are kept. The texts are the documents of the engine, stored as they are. */

export interface SavedBook {
  /** The game in progress, or null when there is none. */
  game: string | null;
  /** What earlier games have found, kept apart from the game in progress. */
  memory: string | null;
  /** When the game in progress was written, as an ISO 8601 time. */
  savedAt: string | null;
  /** The saves the reader has made, by id: see `slots.ts`. */
  slots: Readonly<Record<string, string>>;
}

/** What to write; null removes. Slots not named are left as they are. */
export type Changes = Partial<Omit<SavedBook, 'slots'>> & {
  slots?: Readonly<Record<string, string | null>>;
};

/** The saves after a change of some of them. */
export function changedSlots(
  slots: SavedBook['slots'],
  changes: NonNullable<Changes['slots']>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries({ ...slots, ...changes }).flatMap(([id, text]) =>
      text === null ? [] : [[id, text]],
    ),
  );
}

export const emptyBook = (): SavedBook => ({ game: null, memory: null, savedAt: null, slots: {} });

/** Writes take effect in the order they are asked for, and a read sees those asked before it. */
export interface SaveStore {
  read(storyId: string): Promise<SavedBook>;
  /**
   * Writes all together or not at all. Given a function, it is called with what is stored at that
   * moment and nothing else can be written in between, not even by another window of the app.
   */
  write(storyId: string, changes: Changes | ((stored: SavedBook) => Changes)): Promise<void>;
}

/** A store that lasts as long as the page: for tests, and where nothing else works. */
export function memoryStore(): SaveStore {
  const books = new Map<string, SavedBook>();
  const read = (storyId: string) => books.get(storyId) ?? emptyBook();
  return {
    read: async (storyId) => ({ ...read(storyId) }),
    write: async (storyId, changes) => {
      const stored = read(storyId);
      const { slots, ...written } =
        typeof changes === 'function' ? changes({ ...stored }) : changes;
      books.set(storyId, {
        ...stored,
        ...written,
        slots: slots ? changedSlots(stored.slots, slots) : stored.slots,
      });
    },
  };
}
