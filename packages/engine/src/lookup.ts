import { EngineError } from './errors';

/** How many of an item are carried. Names such as `constructor` must not reach the prototype. */
export function quantityOf(inventory: Readonly<Record<string, number>>, item: string): number {
  return Object.hasOwn(inventory, item) ? (inventory[item] ?? 0) : 0;
}

/**
 * Reads a name from a story or state record. A missing name means the two do not belong
 * together: it is reported rather than replaced with a default.
 */
export function lookup<T>(record: Record<string, T>, name: string): T {
  const value = Object.hasOwn(record, name) ? record[name] : undefined;
  if (value === undefined) {
    throw new EngineError('story-mismatch', `The story and the state disagree on "${name}"`);
  }
  return value;
}
