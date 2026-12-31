/** What the games of this book have found, and the way to forget it. */
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BookText } from '../books/catalogue';
import type { Discoveries } from '../game/discoveries';
import { Confirm } from './Confirm';
import { useBookWords } from './words';

export interface FoundProps {
  discoveries: Discoveries;
  text: BookText;
  /** Says whether it could be forgotten. Without it the way to forget is offered elsewhere. */
  onForget?: (() => Promise<boolean>) | undefined;
}

/** Forgets what has been found, after a question. */
export function Forget({ onForget }: { onForget: () => Promise<boolean> }) {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <>
      {failed && <p role="alert">{t('found.failed')}</p>}
      <button type="button" className="quiet" onClick={() => setConfirming(true)}>
        {t('found.forget')}
      </button>
      {confirming && (
        <Confirm
          title={t('found.forgetTitle')}
          body={t('found.forgetBody')}
          keep={t('found.keep')}
          yes={t('found.forgetYes')}
          onKeep={() => setConfirming(false)}
          onYes={() => {
            setConfirming(false);
            void onForget().then((done) => setFailed(!done));
          }}
        />
      )}
    </>
  );
}

export function Found({ discoveries, text, onForget }: FoundProps) {
  const { t } = useTranslation();
  const { marks } = useBookWords(text);
  const titleId = useId();
  const { endings, secrets, unfoundEndings, explored } = discoveries;

  const named = (titles: string[]) => (
    <ul>
      {titles.map((title, index) => (
        <li key={index} {...marks}>
          {title}
        </li>
      ))}
    </ul>
  );

  return (
    <section className="found" aria-labelledby={titleId}>
      <h2 id={titleId}>{t('found.title')}</h2>
      <h3>{t('found.endings')}</h3>
      {endings.length > 0 ? named(endings) : <p>{t('found.noEndings')}</p>}
      {unfoundEndings !== null && unfoundEndings > 0 && (
        <p>{t('found.unfound', { count: unfoundEndings })}</p>
      )}
      {secrets.length > 0 && (
        <>
          <h3>{t('found.secrets')}</h3>
          {named(secrets)}
        </>
      )}
      <p>{t('found.explored', { percent: explored })}</p>
      {onForget && <Forget onForget={onForget} />}
    </section>
  );
}
