/** What Google's adverts collect, said in the page about the app, and the way to choose again. */
import { useEffect, useRef, useState } from 'react';
import { asksNotToBeTracked } from '../support/adRules';
import { GOOGLE_SETTINGS, HOW_GOOGLE_USES_DATA } from '../support/adLinks';
import { adsense } from '../support/adsense';
import { adSwitch } from '../support/adSwitch';
import { OUTSIDE } from '../support/links';
import { useAdTexts } from './useAdTexts';

export function AdPrivacy() {
  const t = useAdTexts();
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState<'notOpened' | 'paused' | null>(null);

  const screen = useRef<AbortController>(null);
  useEffect(() => {
    const here = new AbortController();
    screen.current = here;
    return () => here.abort();
  }, []);

  const review = async () => {
    const left = screen.current?.signal;
    if (!left) {
      return;
    }
    setFailed(null);
    setAsking(true);
    // With no network there is nobody to ask, and the message cannot be had either. While the answer
    // is waited for the reader may go anywhere.
    const paused = navigator.onLine && !(await adSwitch.now());
    const opened = !paused && (await adsense.review(left));
    setAsking(false);
    setFailed(paused ? 'paused' : opened ? null : 'notOpened');
  };

  return (
    <>
      <h2>{t('privacy.title')}</h2>
      <p>{t('privacy.where', { review: t('privacy.review') })}</p>
      <p>{t('privacy.what')}</p>
      {asksNotToBeTracked() ? (
        <p>{t('privacy.refused')}</p>
      ) : (
        <>
          <p>{t('privacy.signal')}</p>
          <p>{t('privacy.consent')}</p>
          <p>
            <button type="button" aria-disabled={asking} onClick={() => !asking && void review()}>
              {t('privacy.review')}
            </button>
          </p>
          <p role="status" className="aside">
            {failed && t(`privacy.${failed}`)}
          </p>
        </>
      )}
      <ul>
        <li>
          <a href={HOW_GOOGLE_USES_DATA} {...OUTSIDE}>
            {t('privacy.google')}
          </a>
        </li>
        <li>
          <a href={GOOGLE_SETTINGS} {...OUTSIDE}>
            {t('privacy.settings')}
          </a>
        </li>
      </ul>
    </>
  );
}
