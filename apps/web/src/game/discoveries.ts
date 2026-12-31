/** What the games of a reader have found in a book, as they may be told it. */
import type { GameMemory } from '@bivio/engine';
import type { Book, BookText } from '../books/catalogue';

export interface Discoveries {
  /** Titles of the endings reached, and of the secrets found. */
  endings: string[];
  secrets: string[];
  /** Null unless the story lets the reader know how many there are. */
  unfoundEndings: number | null;
  /** Whole percent of the places of the book, 100 only when there is none left. */
  explored: number;
}

/**
 * Whether a new game would start with something found before: an ending, a secret, or a place
 * other than the first.
 */
export function remembersSomething(start: string, memory: GameMemory): boolean {
  const { endings, secrets, visited, passages } = memory;
  return (
    endings.length > 0 ||
    secrets.length > 0 ||
    passages.length > 0 ||
    visited.some((section) => section !== start)
  );
}

export function discoveriesOf(book: Book, memory: GameMemory, text: BookText): Discoveries {
  const { story } = book;
  const known = <T>(table: Record<string, T>, names: readonly string[]) =>
    names.flatMap((name) => (Object.hasOwn(table, name) ? [table[name] as T] : []));
  const endings = known(story.endings, memory.endings);
  const seen = known(story.sections, memory.visited).length;
  return {
    endings: endings.map((ending) => text(ending.titleKey)),
    secrets: known(story.secrets, memory.secrets).map((secret) => text(secret.titleKey)),
    unfoundEndings: story.revealsEndingCount
      ? Object.keys(story.endings).length - endings.length
      : null,
    explored: Math.floor((seen / Object.keys(story.sections).length) * 100),
  };
}
