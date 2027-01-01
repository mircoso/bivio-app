/** The character sheet: only what the story lets the reader see. */
import type { GameState, Story } from '@bivio/engine';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { BookText } from '../books/catalogue';
import { OWN, useOwnWords } from './own-words';
import { useBookWords } from './words';

/** Whether the sheet of a picture book would have anything to say at any point of it. */
export const sheetUsed = ({ layout, stats, items, keywordNames }: Story) =>
  layout !== 'picture' ||
  Object.values(stats).some((stat) => !stat.hidden) ||
  Object.keys(items).length > 0 ||
  Object.keys(keywordNames).length > 0;

export interface SheetProps {
  id: string;
  /** On a narrow screen; a wide one always shows the sheet. */
  open: boolean;
  story: Story;
  state: GameState;
  text: BookText;
}

export function Sheet({ id, open, story, state, text }: SheetProps) {
  const { t } = useTranslation();
  const { marks, words, sentence } = useBookWords(text);
  const own = useOwnWords(text);
  const named = useId();
  /** The book's own name for the sheet, which says its language. */
  const title = text(`ui.${OWN.sheetTitle}`);
  const stats = Object.entries(story.stats).filter(([, stat]) => !stat.hidden);
  const items = Object.entries(story.items).filter(([name]) =>
    Object.hasOwn(state.inventory, name),
  );
  const notes = Object.entries(story.keywordNames).filter(([name]) =>
    state.keywords.includes(name),
  );
  // A picture book says nothing of what it does not use.
  const carries = story.layout !== 'picture' || Object.keys(story.items).length > 0;

  return (
    <aside
      id={id}
      className="sheet"
      data-open={open}
      aria-label={title ? undefined : t('sheet.title')}
      aria-labelledby={title ? named : undefined}
    >
      {title && (
        <span id={named} hidden {...marks}>
          {title}
        </span>
      )}
      {stats.length > 0 && (
        <>
          <h2>{own(OWN.stats, t('sheet.stats'))}</h2>
          <dl>
            {stats.map(([name, stat]) => (
              <div key={name}>
                <dt>{words(stat.nameKey)}</dt>
                <dd>
                  {stat.max === undefined || stat.hideMax
                    ? state.stats[name]
                    : t('sheet.statValue', { value: state.stats[name], max: stat.max })}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {carries && <h2>{own(OWN.items, t('sheet.items'))}</h2>}
      {!carries ? null : items.length === 0 ? (
        <p>{own(OWN.noItems, t('sheet.noItems'))}</p>
      ) : (
        <ul>
          {items.map(([name, item]) => {
            const count = state.inventory[name] ?? 0;
            return (
              <li key={name}>
                {count === 1
                  ? words(item.nameKey)
                  : sentence((word) => t('sheet.quantity', { name: word(item.nameKey), count }))}
              </li>
            );
          })}
        </ul>
      )}
      {notes.length > 0 && (
        <>
          <h2>{own(OWN.notes, t('sheet.notes'))}</h2>
          <ul>
            {notes.map(([name, key]) => (
              <li key={name}>{words(key)}</li>
            ))}
          </ul>
        </>
      )}
    </aside>
  );
}
