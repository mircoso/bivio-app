/**
 * Keeps Google's script in the book that brought it. Nothing can take a script out of a page where
 * it has run, so going anywhere else loads the page anew: a book for children is never read in the
 * same page as it, nor is the library.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { browserWorkers } from '../platform/storage';
import { adsense } from '../support/adsense';
import type { Donation } from '../support/donation';
import { leaveWord } from '../support/goingOn';
import { useArrival } from './arrival';
import { useCounter } from './counting';
import { aboutLink, bookLink } from './route';
import { useAdTexts } from './useAdTexts';
import { useOnline } from './useNetwork';

/** How long what is being written is waited for, in milliseconds. */
const WRITING = 3_000;

/** The page about the app, told from a book: none is named like this. */
export const ABOUT = '#about';

export interface AdsApartProps {
  /** The book that is open, its reading and its opinions alike, or what other screen is shown. */
  screen: string | null;
  /** Once what the reader has done is on the device, or could not be. */
  settled: (() => Promise<void>) | undefined;
  language: string;
  donation: Donation;
  children: ReactNode;
}

/** In place of a screen that only a page loaded anew may show, while there is none to be had. */
function NoWayYet({ from }: { from: string | null }) {
  const t = useAdTexts();
  const title = useArrival(true);
  return (
    <div className="screen">
      <main>
        <h1 ref={title} tabIndex={-1}>
          {t('away.title')}
        </h1>
        <p>{t('away.text')}</p>
        <p>
          <a href={from === null || from === ABOUT ? aboutLink : bookLink(from)}>
            {t('away.back')}
          </a>
        </p>
      </main>
    </div>
  );
}

export function AdsApart({ screen, settled, language, donation, children }: AdsApartProps) {
  const counter = useCounter();
  const online = useOnline();
  const [shown, setShown] = useState(screen);
  // The script is only ever asked for by the screen that is shown.
  const leaving = screen !== shown && adsense.alive();
  if (screen !== shown && !leaving) {
    setShown(screen);
  }
  // With no network only the service worker has the page to give: the browser would say it cannot be
  // reached, in place of the app.
  const ready = leaving && (online || Boolean(browserWorkers()?.controller));

  // A game that could not be saved is not waited for: it has already gone with the book.
  useEffect(() => {
    if (!ready) {
      return;
    }
    let current = true;
    const go = () => {
      if (current) {
        current = false;
        leaveWord({
          language,
          uncounted: counter.excluded() && !counter.lasting(),
          invited: !donation.due(),
        });
        adsense.reload();
      }
    };
    const late = window.setTimeout(go, WRITING);
    void (settled?.() ?? Promise.resolve()).then(go);
    return () => {
      current = false;
      window.clearTimeout(late);
    };
  }, [ready, settled, language, donation, counter]);

  if (!leaving) {
    return children;
  }
  return ready ? null : <NoWayYet from={shown} />;
}
