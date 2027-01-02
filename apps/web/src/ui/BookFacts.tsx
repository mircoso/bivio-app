/** What a book says of itself, for whoever is choosing it. */
import { useTranslation } from 'react-i18next';
import type { About } from '../books/about';
import { ADULT } from '../books/audience';

/** From this many minutes a reading is told in hours. */
const HOURS_FROM = 90;

export function BookFacts({ about }: { about: About }) {
  const { t } = useTranslation();
  const { genres = [], audience, readingMinutes } = about;
  if (genres.length === 0 && !audience && readingMinutes === undefined) {
    return null;
  }
  return (
    <ul className="facts" aria-label={t('book.facts')}>
      {genres.map((genre) => (
        <li key={genre}>{t(`genre.${genre}`)}</li>
      ))}
      {audience && (
        <li>
          {audience.minAge >= ADULT ? t('book.adults') : t('book.age', { age: audience.minAge })}
        </li>
      )}
      {readingMinutes !== undefined && (
        <li>
          {readingMinutes < HOURS_FROM
            ? t('book.minutes', { count: readingMinutes })
            : t('book.hours', { count: Math.round(readingMinutes / 60) })}
        </li>
      )}
    </ul>
  );
}
