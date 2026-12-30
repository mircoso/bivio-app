/** Invites to install the app, where that can be done and has not been refused. */
import { useId, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { Install } from '../pwa/install';

export function InstallHint({ install }: { install: Install }) {
  const { t } = useTranslation();
  const state = useSyncExternalStore(install.subscribe, install.snapshot);
  const titleId = useId();
  if (state === 'hidden') {
    return null;
  }
  return (
    <section className="notice install" aria-labelledby={titleId}>
      <h2 id={titleId}>{t('install.title')}</h2>
      <p>{t(state === 'ios' ? 'install.ios' : 'install.offer')}</p>
      <div className="row">
        {state === 'offer' && (
          <button type="button" onClick={() => void install.accept()}>
            {t('install.action')}
          </button>
        )}
        <button type="button" className="quiet" onClick={install.dismiss}>
          {t('install.dismiss')}
        </button>
      </div>
    </section>
  );
}
