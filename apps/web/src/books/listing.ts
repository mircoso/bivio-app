/**
 * The books as a list shows them, without anything of what is inside: the whole of a book is
 * brought only when it is opened.
 */
import { fillPlaceholders, type Locale, type Story } from '@bivio/engine';
import { matchLanguage } from '../i18n/match';
import type { About } from './about';
import type { Book } from './catalogue';

export interface Listing {
  id: string;
  story: Pick<Story, 'baseLanguage' | 'titleKey' | 'descriptionKey' | 'cover'> & About;
  /** At least the texts of what the list shows. */
  locales: ReadonlyMap<string, Locale>;
  /** The base language of the story first, then the others in alphabetical order. */
  languages: string[];
  /** The address of each picture it has at hand, by the path the story declares it with. */
  images: ReadonlyMap<string, string>;
  /** Not published: only its administrator has it in the list. */
  waiting?: boolean;
}

/** A book brought whole. */
export interface Opened {
  book: Book;
  /**
   * Whether all of it has been kept on the device to be read with no network: null where nothing
   * can be kept.
   */
  kept: Promise<boolean | null>;
}

export interface Catalogue {
  books: Listing[];
  /** Folders that could not be read as a book. */
  broken: string[];
  /** Locale files left out because their name is not a language tag. */
  skipped: string[];
  /** A book that needs no bringing: undefined otherwise. */
  peek: (id: string) => Opened | undefined;
  /** Rejects when the book can be had neither from the device nor from the network. */
  open: (id: string) => Promise<Opened>;
}

export interface BookText {
  /** The text of a key, with the answers of the reader in place of their placeholders. */
  (key: string, variables?: Readonly<Record<string, string>>): string;
  /** The language the texts are really in. */
  language: string;
}

/** The texts of a book in a language, or in its base language when it does not have that one. */
export function bookText(
  book: Pick<Listing, 'story' | 'locales' | 'languages'>,
  language: string,
): BookText {
  const chosen = matchLanguage(language, book.languages) ?? book.story.baseLanguage;
  const texts = book.locales.get(chosen) ?? {};
  const base = book.locales.get(book.story.baseLanguage) ?? {};
  const text = (key: string, variables: Readonly<Record<string, string>> = {}) =>
    fillPlaceholders(texts[key] ?? base[key] ?? '', variables);
  return Object.assign(text, { language: chosen });
}
