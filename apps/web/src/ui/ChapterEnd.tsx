/**
 * The pause between two chapters: what has ended, and whether to go on or leave it for today. The
 * game is already at the beginning of the next chapter, and kept there.
 */
import { chapterOf, textValues, type GameState, type Story } from '@bivio/engine';
import { useLayoutEffect, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { BookText } from '../books/catalogue';
import { OWN, useOwnWords } from './own-words';
import { useQuietMoment } from './quiet';
import { useBookWords } from './words';

export interface ChapterEndProps {
  story: Story;
  text: BookText;
  /** The game as it was on the last page of the chapter. */
  before: GameState;
  /** The game is on the device; null when it cannot be. */
  kept: boolean | null;
  page: RefObject<HTMLElement | null>;
  onGoOn: () => void;
  onStop: () => void;
}

/** The words of the pause: for a child two short lines, without a heading. */
export function ChapterEnd({ story, text, before, kept, page }: ChapterEndProps) {
  const { t } = useTranslation();
  const { sentence } = useBookWords(text);
  const own = useOwnWords(text);
  const title = chapterOf(story, before.sectionId)?.titleKey ?? '';
  const inPictures = story.layout === 'picture';
  return (
    <article ref={page} className="page" tabIndex={-1} data-turned>
      {inPictures ? (
        <>
          <p>{own(OWN.chapterEnd, t('chapter.over'))}</p>
          {!text(`ui.${OWN.chapterEnd}`) && <p>{t('chapter.more')}</p>}
        </>
      ) : (
        <>
          <h2 className="chapter">
            {own(
              OWN.chapterEnd,
              sentence((name) =>
                t('chapter.end', { title: name(title, textValues(story, before, text)) }),
              ),
            )}
          </h2>
          {/* Its place is there while it is being written: nothing moves under the finger. */}
          {kept !== null && (
            <p style={{ visibility: kept ? undefined : 'hidden' }}>{t('chapter.kept')}</p>
          )}
        </>
      )}
    </article>
  );
}

/** What can be done there. It comes up under the finger that made the last choice of the chapter. */
export function ChapterEndWays({ text, onGoOn, onStop }: ChapterEndProps) {
  const { t } = useTranslation();
  const own = useOwnWords(text);
  const quiet = useQuietMoment();
  useLayoutEffect(() => quiet.begin(), [quiet]);
  return (
    <nav
      aria-label={t('reader.choices')}
      onPointerDownCapture={quiet.pointerDown}
      onPointerCancelCapture={quiet.pointerCancel}
      onMouseDownCapture={quiet.mouseDown}
      onClickCapture={quiet.click}
    >
      <ul className="fork">
        <li>
          <button type="button" className="way" onClick={onGoOn}>
            {own(OWN.chapterGoOn, t('chapter.goOn'))}
          </button>
        </li>
        <li>
          <button type="button" className="way" onClick={onStop}>
            {own(OWN.chapterStop, t('chapter.stop'))}
          </button>
        </li>
      </ul>
    </nav>
  );
}
