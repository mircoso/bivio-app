/** The controls that narrow and order the library, and how many books are left. */
import { useId, useRef, type ReactNode, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { NO_FILTER, type Band, type Filter } from '../books/filters';
import type { Genre } from '@bivio/engine';

export interface FiltersProps {
  filter: Filter;
  genres: readonly Genre[];
  ages: readonly Band[];
  shown: number;
  /** `again` is true while the same control is still being moved through. */
  onFilter: (filter: Filter, again: boolean) => void;
  /** The first control, so that the focus can be given back to it. */
  first: RefObject<HTMLSelectElement | null>;
  /** What else puts the books in front of the reader, such as their order. */
  children?: ReactNode;
}

/** The value of the choice that filters nothing. */
const ALL = '';

export function Filters({ filter, genres, ages, shown, onFilter, first, children }: FiltersProps) {
  const { t } = useTranslation();
  const id = useId();
  /**
   * The control that has changed since it got the focus. On some systems every arrow pressed on a
   * closed list changes it: the values gone through are not steps to go back over.
   */
  const changed = useRef<EventTarget | null>(null);
  const change = (next: Filter, control: EventTarget) => {
    onFilter(next, changed.current === control);
    changed.current = control;
  };
  const left = () => {
    changed.current = null;
  };
  const filtering = genres.length > 0 || ages.length > 0;
  if (!filtering && !children) {
    return null;
  }
  return (
    <div className="filters">
      {genres.length > 0 && (
        <p>
          <label htmlFor={`${id}-genre`}>{t('filter.genre')}</label>
          <select
            id={`${id}-genre`}
            ref={first}
            value={filter.genre ?? ALL}
            onBlur={left}
            onChange={(event) =>
              change({ ...filter, genre: event.target.value || null }, event.target)
            }
          >
            <option value={ALL}>{t('filter.allGenres')}</option>
            {genres.map((genre) => (
              <option key={genre} value={genre}>
                {t(`genre.${genre}`)}
              </option>
            ))}
          </select>
        </p>
      )}
      {ages.length > 0 && (
        <p>
          <label htmlFor={`${id}-age`}>{t('filter.age')}</label>
          <select
            id={`${id}-age`}
            ref={genres.length > 0 ? undefined : first}
            value={filter.age ?? ALL}
            onBlur={left}
            onChange={(event) =>
              change({ ...filter, age: Number(event.target.value) || NO_FILTER.age }, event.target)
            }
          >
            <option value={ALL}>{t('filter.allAges')}</option>
            {ages.map(({ from, to }) => (
              <option key={from} value={from}>
                {to === null ? t('filter.ageFrom', { from }) : t('filter.ageRange', { from, to })}
              </option>
            ))}
          </select>
        </p>
      )}
      {children}
      {filtering && (
        <p className="count" role="status" data-testid="shelf-count">
          {t('filter.count', { count: shown })}
        </p>
      )}
    </div>
  );
}
