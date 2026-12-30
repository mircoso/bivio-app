/**
 * The words of a book can be in another language than the interface around them, written the other
 * way. Wherever they appear they say so, to the browser and to screen readers.
 */
import { Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { BookText } from '../books/catalogue';

/** Holds the place of a word of the book inside a sentence of the interface. */
const HOLE = '\u0000';

export function useBookWords(text: BookText) {
  const { i18n } = useTranslation();
  const marks = { lang: text.language, dir: i18n.dir(text.language) };

  const words = (key: string, variables?: Readonly<Record<string, string>>): ReactNode => (
    <span {...marks}>{text(key, variables)}</span>
  );

  /** A sentence of the interface that names things of the book: `name` gives the word of a key. */
  const sentence = (compose: (name: (key: string) => string) => string): ReactNode => {
    const keys: string[] = [];
    const name = (key: string) => `${HOLE}${keys.push(key) - 1}${HOLE}`;
    // Between the holes' marks there are, in turn, words of the interface and numbers of keys.
    return compose(name)
      .split(HOLE)
      .map((part, i) => (
        <Fragment key={i}>{i % 2 === 0 ? part : words(keys[Number(part)] as string)}</Fragment>
      ));
  };

  return { marks, words, sentence };
}
