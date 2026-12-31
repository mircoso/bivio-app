/** The words a book shouts or whispers, found in its texts so that they can be shown so. */

export interface Sounds {
  big?: readonly string[] | undefined;
  small?: readonly string[] | undefined;
}

export interface Piece {
  text: string;
  size?: 'big' | 'small';
}

const literal = (word: string) => word.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

/**
 * A text cut where the sounds of a book are: whole words only, in the case they are written in, the
 * longest first. The pieces together are the text.
 */
export function splitSounds(text: string, sounds: Sounds | undefined): Piece[] {
  const sizes = new Map<string, 'big' | 'small'>([
    ...(sounds?.big ?? []).map((word) => [word, 'big'] as const),
    ...(sounds?.small ?? []).map((word) => [word, 'small'] as const),
  ]);
  if (sizes.size === 0) {
    return [{ text }];
  }
  const words = [...sizes.keys()].sort((a, b) => b.length - a.length).map(literal);
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(${words.join('|')})(?![\\p{L}\\p{N}])`, 'gu');
  // Split on a group gives, in turn, what is around and what was found.
  return text
    .split(pattern)
    .map((piece, i): Piece =>
      i % 2 ? { text: piece, size: sizes.get(piece) as 'big' | 'small' } : { text: piece },
    )
    .filter((piece) => piece.text !== '') as Piece[];
}
