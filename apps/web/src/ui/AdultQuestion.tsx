/**
 * Asked before anything is written in public: only a grown-up writes the opinions. It is what the
 * reader says of themselves, not a check. A no is not kept, so that a grown-up at the same device
 * can answer for themselves, and it leads back to the book.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface AdultQuestionProps {
  /** The address of the book, to go back to. */
  back: string;
  onYes: () => void;
  onClose: () => void;
}

export function AdultQuestion({ back, onYes, onClose }: AdultQuestionProps) {
  const { t } = useTranslation();
  const [refused, setRefused] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const textId = useId();

  // The question, and then the answer to a no, are read out as they come.
  useEffect(() => box.current?.focus(), [refused]);

  return (
    <div ref={box} tabIndex={-1} role="group" aria-labelledby={textId} className="panel adult">
      <p id={textId}>{t(refused ? 'opinions.adult.refused' : 'opinions.adult.question')}</p>
      {refused ? (
        <div className="row">
          <a href={back}>{t('opinions.back')}</a>
          <button type="button" className="quiet" onClick={onClose}>
            {t('opinions.adult.close')}
          </button>
        </div>
      ) : (
        // Neither answer stands out: nothing pushes towards a yes.
        <div className="row">
          <button key="yes" type="button" onClick={onYes}>
            {t('opinions.adult.yes')}
          </button>
          <button key="no" type="button" onClick={() => setRefused(true)}>
            {t('opinions.adult.no')}
          </button>
        </div>
      )}
    </div>
  );
}
