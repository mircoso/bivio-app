/** The way from a page of the library to the next, and where the reader is among them. */
import { useTranslation } from 'react-i18next';
import { shelfAddress } from '../books/paging';
import type { Filter } from '../books/filters';

export interface PagerProps {
  filter: Filter;
  page: number;
  pages: number;
}

export function Pager({ filter, page, pages }: PagerProps) {
  const { t } = useTranslation();
  return (
    <nav className="pager" aria-label={t('pager.label')}>
      {/* Said again at each page: it is how a screen reader hears of the change. */}
      <p role="status">{t('pager.place', { page, pages })}</p>
      {page > 1 && (
        <a className="button previous" rel="prev" href={shelfAddress(filter, page - 1)}>
          {t('pager.previous')}
        </a>
      )}
      {page < pages && (
        <a className="button next" rel="next" href={shelfAddress(filter, page + 1)}>
          {t('pager.next')}
        </a>
      )}
    </nav>
  );
}
