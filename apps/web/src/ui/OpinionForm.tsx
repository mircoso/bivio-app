/**
 * The form of a review, of a post or of a reply. What is written stays in it until it has been
 * taken. The name is never filled in: not by the app, and not by the browser.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Sent } from '../opinions/client';
import { LIMITS, type Kind, type Submission } from '../opinions/contract';
import { CONTACT_EMAIL, OUTSIDE, SOURCE_URL } from '../support/links';

const STARS = [1, 2, 3, 4, 5];
const STAR = '★';

export interface OpinionFormProps {
  kind: Kind;
  /** The post a reply answers. */
  parent?: number;
  language: string;
  send: (submission: Submission) => Promise<Sent>;
  onSent: () => void;
  onCancel: () => void;
}

export function OpinionForm({ kind, parent, language, send, onSent, onCancel }: OpinionFormProps) {
  const { t } = useTranslation();
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<Exclude<Sent, 'received'> | null>(null);
  const form = useRef<HTMLFormElement>(null);

  // Opened by the reader: the first thing to fill in takes the focus.
  useEffect(() => form.current?.querySelector<HTMLElement>('input, textarea')?.focus(), []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const written = new FormData(event.currentTarget);
    const value = (name: string) => String(written.get(name) ?? '');
    const submission: Submission = {
      kind,
      text: value('text'),
      name: value('name'),
      language,
      spoiler: written.has('spoiler'),
      extra: value('extra'),
      ...(kind === 'review' && { stars: Number(value('stars')) }),
      ...(parent !== undefined && { parent }),
      // The form is there only after a yes to the question.
      adult: true,
    };
    // The fields are required, but spaces alone would pass.
    if (!submission.text.trim() || !submission.name.trim() || submission.stars === 0) {
      setProblem('invalid');
      return;
    }
    setSending(true);
    setProblem(null);
    const outcome = await send(submission);
    setSending(false);
    if (outcome === 'received') {
      onSent();
    } else {
      setProblem(outcome);
    }
  };

  return (
    <form ref={form} className="panel opinion-form" onSubmit={(event) => void submit(event)}>
      {/* Read before writing: who keeps what, who sees it, and how it is taken down. */}
      <div className="before-writing aside">
        <p>{t('opinions.notice')}</p>
        <p>
          {t('opinions.removal')} <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>{' '}
          {t('opinions.removalPublic')}{' '}
          <a href={`${SOURCE_URL}/issues`} {...OUTSIDE}>
            {t('opinions.takeDown')}
          </a>
        </p>
      </div>
      {kind === 'review' && (
        <fieldset>
          <legend>{t('opinions.stars')}</legend>
          {STARS.map((stars) => (
            <label key={stars} className="check">
              <input type="radio" name="stars" value={stars} required />
              <span aria-hidden="true">
                {stars} {STAR}
              </span>
              <span className="visually-hidden">{t('opinions.starCount', { count: stars })}</span>
            </label>
          ))}
        </fieldset>
      )}
      <label>
        {t('opinions.text')}
        <textarea name="text" rows={5} required maxLength={LIMITS.text} dir="auto" />
      </label>
      <label>
        {t('opinions.name')}
        <input name="name" required maxLength={LIMITS.name} autoComplete="off" dir="auto" />
      </label>
      <label className="check">
        <input type="checkbox" name="spoiler" />
        {t('opinions.spoiler')}
      </label>
      {/* No reader sees or reaches it: what fills it is not one. */}
      <div className="visually-hidden">
        <input name="extra" tabIndex={-1} aria-hidden="true" autoComplete="off" />
      </div>
      {problem && <p role="alert">{t(`opinions.problem.${problem}`)}</p>}
      <div className="row">
        <button type="submit" disabled={sending}>
          {t(sending ? 'opinions.sending' : 'opinions.send')}
        </button>
        <button type="button" className="quiet" onClick={onCancel}>
          {t('opinions.cancel')}
        </button>
      </div>
    </form>
  );
}
