/** The words of the app that a book may say in its own way: see `OWN_WORDS` of the engine. */
import type { ReactNode } from 'react';
import type { BookText } from '../books/catalogue';
import { useBookWords } from './words';

/** The keys of those words, without their `ui.` prefix. */
export const OWN = {
  sheetOpen: 'sheet.open',
  sheetClose: 'sheet.close',
  sheetTitle: 'sheet.title',
  stats: 'sheet.stats',
  items: 'sheet.items',
  noItems: 'sheet.noItems',
  notes: 'sheet.notes',
  mapOpen: 'map.open',
  mapTitle: 'map.title',
  chapterEnd: 'chapter.end',
  chapterGoOn: 'chapter.goOn',
  chapterStop: 'chapter.stop',
} as const;

export function useOwnWords(text: BookText) {
  const { marks } = useBookWords(text);

  /** The words of the book for `key`, marked as its own; those of the app when it has none. */
  return (key: (typeof OWN)[keyof typeof OWN], fallback: ReactNode): ReactNode => {
    const own = text(`ui.${key}`);
    return own ? (
      <span className="own-words" {...marks}>
        {own}
      </span>
    ) : (
      fallback
    );
  };
}
