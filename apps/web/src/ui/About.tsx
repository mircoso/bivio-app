/** What the app is: its version and licence, where its sources are, and what it carries of others. */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { version } from '../../package.json';
import { FALLBACK_LANGUAGE, uiLanguages } from '../i18n';
import { adProvider } from '../support/adRules';
import { OUTSIDE, SOURCE_URL } from '../support/links';
import { privacyPath } from '../support/privacyPath';
import { AdPrivacy } from './AdPrivacy';
import { useArrival } from './arrival';
import { DonateLink } from './Donate';
import { LanguageSelect, type LanguageProps } from './LanguageSelect';
import { useOpinions } from './opinions-context';
import { libraryAddress } from './shelfFilter';
import { Visits } from './Visits';

/** A licence is quoted as it is written, in English. */
function LicenseText({ label, text }: { label: string; text: string }) {
  return (
    <details>
      <summary>{label}</summary>
      <pre lang="en" dir="ltr">
        {text}
      </pre>
    </details>
  );
}

/** Null while they are on their way. */
function useTexts() {
  const [texts, setTexts] = useState<typeof import('../about/texts') | 'failed' | null>(null);
  useEffect(() => {
    let current = true;
    import('../about/texts')
      .then((loaded) => current && setTexts(loaded))
      .catch((error: unknown) => {
        console.error('The texts of the licences cannot be read', error);
        if (current) {
          setTexts('failed');
        }
      });
    return () => {
      current = false;
    };
  }, []);
  return texts;
}

export function About({
  arrived,
  language,
  onLanguage,
}: Omit<LanguageProps, 'languages'> & { arrived: boolean }) {
  const { t, i18n } = useTranslation();
  const title = useArrival(arrived);
  const opinions = useOpinions();
  const loaded = useTexts();
  const texts = loaded === 'failed' ? null : loaded;

  useEffect(() => {
    document.title = t('about.title');
  });

  return (
    <div className="screen about">
      <header className="bar">
        <a href={libraryAddress()}>{t('reader.back')}</a>
        <LanguageSelect language={language} languages={uiLanguages} onLanguage={onLanguage} />
      </header>
      <main>
        <h1 ref={title} tabIndex={-1}>
          {t('about.title')}
        </h1>
        <p className="tagline">{t('app.tagline')}</p>
        <p className="aside">{t('about.version', { version })}</p>

        <h2>{t('about.licenseTitle')}</h2>
        <p>{t('about.copyright')}</p>
        <p>{t('about.license')}</p>
        <p>{t('about.warranty')}</p>
        <p>{t('about.books')}</p>
        {loaded === 'failed' && <p role="alert">{t('about.unavailable')}</p>}
        {texts && <LicenseText label={t('about.readLicense')} text={texts.license} />}

        {opinions && (
          <>
            <h2>{t('opinions.title')}</h2>
            <p>{t('opinions.adults')}</p>
          </>
        )}

        <Visits />
        {__WITH_ADS__ && adProvider() === 'adsense' && <AdPrivacy />}
        <p>
          <a href={`./${privacyPath(i18n.resolvedLanguage ?? FALLBACK_LANGUAGE)}`}>
            {t('privacy.link')}
          </a>
        </p>

        <h2>{t('about.sourceTitle')}</h2>
        <p>
          <a href={SOURCE_URL} {...OUTSIDE}>
            {t('about.source')}
          </a>
        </p>

        <h2>{t('about.thirdPartyTitle')}</h2>
        <p>{t('about.thirdParty')}</p>
        <ul className="notices">
          {texts?.notices.map((one) => (
            <li key={`${one.name}@${one.version}`}>
              <a href={one.source} lang="en" {...OUTSIDE}>
                {[one.name, one.version].join(' ')}
              </a>
              <span className="aside">{one.license}</span>
              <LicenseText label={t('about.licenseOf', { name: one.name })} text={one.text} />
            </li>
          ))}
        </ul>

        <h2>{t('support.title')}</h2>
        <p>{t('about.support')}</p>
        <p>
          <DonateLink />
        </p>
      </main>
    </div>
  );
}
