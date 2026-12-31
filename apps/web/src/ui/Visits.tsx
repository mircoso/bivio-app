/** What is counted of a visit, said in the page about the app, with the switch that stops it. */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCounter } from './counting';

export function Visits() {
  const { t } = useTranslation();
  const counter = useCounter();
  const [excluded, setExcluded] = useState(counter.excluded);
  const [lasting, setLasting] = useState(counter.lasting);
  const refused = counter.browserRefuses();

  return (
    <>
      <h2>{t('visits.title')}</h2>
      <p>{t('visits.what')}</p>
      {!counter.active && <p className="aside">{t('visits.off')}</p>}
      <label className="check">
        <input
          type="checkbox"
          checked={refused || excluded}
          disabled={refused}
          onChange={(event) => {
            counter.exclude(event.target.checked);
            setExcluded(event.target.checked);
            setLasting(counter.lasting());
          }}
        />
        {t('visits.exclude')}
      </label>
      {refused && <p className="aside">{t('visits.refused')}</p>}
      {!refused && !lasting && <p className="aside">{t('visits.notKept')}</p>}
    </>
  );
}
