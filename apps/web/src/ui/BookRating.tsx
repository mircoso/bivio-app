/** What readers thought of a book, said beside it: the average, and the way to the opinions. */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Rating } from '../opinions/contract';
import { useOpinions } from './opinions-context';
import { opinionsLink } from './route';

const STAR = '★';

export function Average({ rating }: { rating: Rating }) {
  const { t, i18n } = useTranslation();
  const average = new Intl.NumberFormat(i18n.language, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(rating.average);
  return (
    <>
      <span aria-hidden="true">{STAR} </span>
      {t('opinions.summary', { average, count: rating.count })}
    </>
  );
}

/**
 * The line of a book's average. It is there from the start, so that nothing moves when the average
 * arrives: the library never waits for it.
 */
export function BookRating({ bookId }: { bookId: string }) {
  const opinions = useOpinions();
  const [ratings, setRatings] = useState(() => opinions?.knownRatings() ?? null);
  useEffect(() => {
    let current = true;
    void opinions?.ratings().then((had) => current && setRatings(had));
    return () => {
      current = false;
    };
  }, [opinions]);

  if (!opinions) {
    return null;
  }
  const rating = ratings?.[bookId];
  return <p className="rating aside">{rating && <Average rating={rating} />}</p>;
}

/** `forParents` puts it under a heading for them, on the page of a book for young children. */
export function OpinionsLink({ bookId, forParents }: { bookId: string; forParents?: boolean }) {
  const { t } = useTranslation();
  if (!useOpinions()) {
    return null;
  }
  return (
    <div className={forParents ? 'opinions-link for-grown-ups' : 'opinions-link'}>
      {forParents && <h2>{t('opinions.parents')}</h2>}
      <a href={opinionsLink(bookId)}>{t('opinions.link')}</a>
      <BookRating bookId={bookId} />
    </div>
  );
}
