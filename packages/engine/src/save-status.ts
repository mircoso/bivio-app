/**
 * What can be told of a saved game without its book, such as for a list of books that has not
 * loaded any. It reads data only: what is asked of a save in earnest is `loadSave`.
 */

/** Whether the game a saved document holds is over. One that cannot be read is not. */
export function isEndedSave(text: string): boolean {
  try {
    const document = JSON.parse(text) as { state?: { status?: unknown } | null } | null;
    return document?.state?.status === 'ended';
  } catch {
    return false;
  }
}
