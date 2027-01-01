/**
 * The words of a book can be in another language than the interface around them, written the other
 * way. Wherever they appear they say so, to the browser and to screen readers.
 */
import { Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { BookText } from '../books/catalogue';

/** Holds the place of a word of the book inside a sentence of the interface. */
const HOLE = '\u0000';

/** Gives the word of a key a place in a sentence. */
export type Name = (key: string, values?: Readonly<Record<string, string>>) => string;
/** Gives a place to words already put together in the language of the book. */
export type Say = (words: string) => string;

export function useBookWords(text: BookText) {
  const { i18n } = useTranslation();
  const marks = { lang: text.language, dir: i18n.dir(text.language) };

  const words = (key: string, values?: Readonly<Record<string, string>>): ReactNode => (
    <span {...marks}>{text(key, values)}</span>
  );

  /** A sentence of the interface that names things of the book. */
  const sentence = (compose: (name: Name, say: Say) => string): ReactNode => {
    const said: string[] = [];
    const say: Say = (word) => `${HOLE}${said.push(word) - 1}${HOLE}`;
    const name: Name = (key, values) => say(text(key, values));
    // Between the holes' marks there are, in turn, words of the interface and numbers of holes.
    return compose(name, say)
      .split(HOLE)
      .map((part, i) => (
        <Fragment key={i}>
          {i % 2 === 0 ? part : <span {...marks}>{said[Number(part)]}</span>}
        </Fragment>
      ));
  };

  return { marks, words, sentence };
}
