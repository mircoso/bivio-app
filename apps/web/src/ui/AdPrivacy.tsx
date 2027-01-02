/** What Google's adverts collect, said in the page about the app, and the way to choose again. */
import { useState } from 'react';
import { asksNotToBeTracked } from '../support/adRules';
import { adsense } from '../support/adsense';
import { OUTSIDE } from '../support/links';
import { useAdTexts } from './useAdTexts';

const HOW_GOOGLE_USES_DATA = 'https://policies.google.com/technologies/partner-sites';
const GOOGLE_SETTINGS = 'https://myadcenter.google.com/';

export function AdPrivacy() {
  const t = useAdTexts();
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);

  const review = async () => {
    setFailed(false);
    setAsking(true);
    const opened = await adsense.review();
    setAsking(false);
    setFailed(!opened);
  };

  return (
    <>
      <h2>{t('privacy.title')}</h2>
      <p>{t('privacy.where')}</p>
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
            {failed && t('privacy.notOpened')}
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
