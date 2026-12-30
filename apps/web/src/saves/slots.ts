/**
 * The saves a reader makes: a game of the engine as it was, under a name. The document is versioned
 * like those of the engine, and the game inside it keeps its own version.
 */

export const SLOT_VERSION = 1;
export const MAX_SLOT_NAME = 60;

export interface Slot {
  name: string;
  /** ISO 8601. */
  savedAt: string;
  /** A saved game, as the engine writes it. */
  save: string;
}

/** A name as it is kept: without spaces to spare. Null when there is none, or it is too long. */
export function slotName(written: string): string | null {
  const name = written.replace(/\s+/g, ' ').trim();
  return name.length > 0 && name.length <= MAX_SLOT_NAME ? name : null;
}

/** Two names a reader would take for the same. */
export const sameName = (one: string, other: string) =>
  one.localeCompare(other, undefined, { sensitivity: 'accent' }) === 0;

export function serializeSlot({ name, savedAt, save }: Slot): string {
  return JSON.stringify({ slotVersion: SLOT_VERSION, name, savedAt, save });
}

export function parseSlot(text: string): Slot | 'damaged' | 'newer' {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return 'damaged';
  }
  const { slotVersion, name, savedAt, save } = (data ?? {}) as Record<string, unknown>;
  if (typeof slotVersion === 'number' && slotVersion > SLOT_VERSION) {
    return 'newer';
  }
  return slotVersion === SLOT_VERSION &&
    typeof name === 'string' &&
    typeof savedAt === 'string' &&
    !Number.isNaN(Date.parse(savedAt)) &&
    typeof save === 'string'
    ? { name, savedAt, save }
    : 'damaged';
}
