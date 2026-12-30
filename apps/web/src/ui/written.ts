import { useTranslation } from 'react-i18next';
import type { Book } from '../books/catalogue';
import { languageName } from '../i18n';

/** The languages a book is written in, as a sentence of the interface. */
export function useWrittenIn(book: Book): string {
  const { t, i18n } = useTranslation();
  const languages = new Intl.ListFormat(i18n.resolvedLanguage, { type: 'conjunction' }).format(
    book.languages.map(languageName),
  );
  return t('library.languages', { languages });
}
