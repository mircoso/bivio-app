/** The page of a book, between the library and the reading: what it is, and the ways into it. */
import type { GameState } from '@bivio/engine';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Book, BookText } from '../books/catalogue';
import { BookFacts } from './BookFacts';
import { Confirm } from './Confirm';
import { Picture } from './Picture';
import { useWrittenIn } from './written';
import { useBookWords } from './words';

export interface IntroductionProps {
  book: Book;
  text: BookText;
  /** The game stored for this book, if any. */
  state: GameState | null;
  onStart: () => void;
  onResume: () => void;
  /** What else the page of the book offers. */
  children?: ReactNode;
}

export function Introduction(props: IntroductionProps) {
  const { book, text, state, onStart, onResume, children } = props;
  const { t } = useTranslation();
  const { marks } = useBookWords(text);
  const writtenIn = useWrittenIn(book);
  const [confirming, setConfirming] = useState(false);
  const { cover, descriptionKey } = book.story;
  const playing = state?.status === 'playing';

  return (
    <div className="introduction">
      <Picture book={book} picture={cover} kind="cover" text={text} />
      {descriptionKey !== undefined && <p {...marks}>{text(descriptionKey)}</p>}
      <BookFacts about={book.story} />
      <p className="aside">{writtenIn}</p>
      {playing ? (
        <div className="row">
          <button type="button" onClick={onResume}>
            {t('library.continue')}
          </button>
          <button type="button" className="quiet" onClick={() => setConfirming(true)}>
            {t('reader.newGame')}
          </button>
        </div>
      ) : (
        <button type="button" onClick={onStart}>
          {t('reader.start')}
        </button>
      )}
      {children}
      {confirming && (
        <Confirm
          onKeep={() => setConfirming(false)}
          onYes={() => {
            setConfirming(false);
            onStart();
          }}
        />
      )}
    </div>
  );
}
