/**
 * Who a book is for, where it changes what the app asks of its reader. It imports nothing: the
 * build reads it too.
 */

/** Under this age a book is for young children. */
const GROWN_ENOUGH = 10;

/** From this age on a book is for adults. It is the highest age a book may declare. */
export const ADULT = 18;

/**
 * A book for young children asks its reader neither for money nor to write anything in public:
 * what is said of it can be read, by the grown-ups, and nothing more.
 */
export const forChildren = (audience: { minAge: number } | undefined) =>
  audience !== undefined && audience.minAge < GROWN_ENOUGH;
