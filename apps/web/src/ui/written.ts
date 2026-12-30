import { useTranslation } from 'react-i18next';
import type { Listing } from '../books/listing';
import { languageName } from '../i18n';

/** The languages a book is written in, as a sentence of the interface. */
export function useWrittenIn(book: Pick<Listing, 'languages'>): string {
  const { t, i18n } = useTranslation();
  const languages = new Intl.ListFormat(i18n.resolvedLanguage, { type: 'conjunction' }).format(
    book.languages.map(languageName),
  );
  return t('library.languages', { languages });
}
