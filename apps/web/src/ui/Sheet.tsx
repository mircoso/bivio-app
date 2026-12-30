/** The character sheet: only what the story lets the reader see. */
import type { GameState, Story } from '@bivio/engine';
import { useTranslation } from 'react-i18next';
import type { BookText } from '../books/catalogue';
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
  const { words, sentence } = useBookWords(text);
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
    <aside id={id} className="sheet" data-open={open} aria-label={t('sheet.title')}>
      {stats.length > 0 && (
        <>
          <h2>{t('sheet.stats')}</h2>
          <dl>
            {stats.map(([name, stat]) => (
              <div key={name}>
                <dt>{words(stat.nameKey)}</dt>
                <dd>
                  {stat.max === undefined
                    ? state.stats[name]
                    : t('sheet.statValue', { value: state.stats[name], max: stat.max })}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {carries && <h2>{t('sheet.items')}</h2>}
      {!carries ? null : items.length === 0 ? (
        <p>{t('sheet.noItems')}</p>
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
          <h2>{t('sheet.notes')}</h2>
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
