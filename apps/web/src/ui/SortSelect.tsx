/** The choice of the order the books are shown in. */
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { isSort, SORTS, type Sort } from '../books/sorting';

export function SortSelect({ sort, onSort }: { sort: Sort; onSort: (sort: Sort) => void }) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <p>
      <label htmlFor={id}>{t('sort.label')}</label>
      <select
        id={id}
        value={sort}
        onChange={(event) => isSort(event.target.value) && onSort(event.target.value)}
      >
        {SORTS.map((one) => (
          <option key={one} value={one}>
            {t(`sort.${one}`)}
          </option>
        ))}
      </select>
    </p>
  );
}
