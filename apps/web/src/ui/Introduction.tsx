/** The page of a book, between the library and the reading: what it is, and the ways into it. */
import { chapterOf, textValues, type GameState } from '@bivio/engine';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Book, BookText } from '../books/catalogue';
import { BookFacts } from './BookFacts';
import { GrownUps } from './GrownUps';
import { Picture } from './Picture';
import { RestartQuestion, type Restart } from './RestartQuestion';
import { useWrittenIn } from './written';
import { useBookWords } from './words';

export interface IntroductionProps {
  book: Book;
  text: BookText;
  /** The game stored for this book, if any. */
  state: GameState | null;
  onStart: () => void;
  restart: Restart;
  onResume: () => void;
  /** In a picture book, what a child is not to reach: asked for with the saves. */
  onSaves?: (() => void) | undefined;
  guarded?: ReactNode;
  /** What else the page of the book offers. */
  children?: ReactNode;
}

export function Introduction(props: IntroductionProps) {
  const { book, text, state, onStart, restart, onResume, onSaves, guarded, children } = props;
  /** In a picture book what undoes a reading is two steps away, here as on its pages. */
  const inPictures = book.story.layout === 'picture';
  const { t } = useTranslation();
  const { marks, sentence } = useBookWords(text);
  const writtenIn = useWrittenIn(book);
  const [confirming, setConfirming] = useState(false);
  const { cover, descriptionKey } = book.story;
  const playing = state?.status === 'playing';
  const chapter = playing ? chapterOf(book.story, state.sectionId) : null;
  const ended = state?.status === 'ended';
  // After an ending the next reading would keep what was found without a word. In a picture book
  // the child is asked nothing.
  const asks = ended && !inPictures && restart.remembered;

  return (
    <div className="introduction">
      <Picture book={book} picture={cover} kind="cover" text={text} />
      {descriptionKey !== undefined && <p {...marks}>{text(descriptionKey)}</p>}
      <BookFacts about={book.story} />
      <p className="aside">{writtenIn}</p>
      {playing && chapter && (
        <p>
          {sentence((name) =>
            t('chapter.current', {
              title: name(chapter.titleKey, textValues(book.story, state, text)),
            }),
          )}
        </p>
      )}
      {playing ? (
        <div className="row">
          <button type="button" onClick={onResume}>
            {t('library.continue')}
          </button>
          {!inPictures && (
            <button type="button" className="quiet" onClick={() => setConfirming(true)}>
              {t('reader.newGame')}
            </button>
          )}
        </div>
      ) : (
        <button type="button" onClick={asks ? () => setConfirming(true) : onStart}>
          {t('reader.start')}
        </button>
      )}
      {children}
      {inPictures && (state || onSaves || guarded) && (
        <div>
          <GrownUps onSaves={onSaves} onRestart={state ? () => setConfirming(true) : undefined}>
            {guarded}
          </GrownUps>
        </div>
      )}
      {confirming && (
        <RestartQuestion {...restart} ended={ended} onClose={() => setConfirming(false)} />
      )}
    </div>
  );
}
