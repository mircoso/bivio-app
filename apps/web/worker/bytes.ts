/** Texts as bytes, and bytes compared without telling where they differ. */

export const bytes = (text: string) => new TextEncoder().encode(text);

export const hex = (from: Uint8Array) =>
  Array.from(from, (byte) => byte.toString(16).padStart(2, '0')).join('');

/** Whether two digests are the same: read to the end, wherever they differ. */
export const equalBytes = (one: Uint8Array, other: Uint8Array): boolean =>
  one.length === other.length &&
  one.reduce((differences, byte, at) => differences | (byte ^ (other[at] as number)), 0) === 0;
