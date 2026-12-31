/** What the reader is told about a new version of the app. Nothing is reloaded unless asked. */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

export interface NewVersionProps {
  /** A new version is waiting. */
  available: boolean;
  /** It was asked for, and the other windows of the app keep it from coming in. */
  held: boolean;
  /** How many times it was asked for, from here or from elsewhere in the app. */
  asked: number;
  /** This device is not keeping the games: reloading would lose the one in memory. */
  unsaved: boolean;
  onReload: () => void;
}

/**
 * Kept free above the notice besides its height, in pixels: the ring of the focus reaches 5 beyond a
 * control (see `:focus-visible`), the height is read as a whole number of pixels while the notice
 * rarely is one, and the browser stops the page on a whole pixel too.
 */
const CLEARANCE = 8;

/**
 * While the notice covers the foot of the screen, the page is scrolled so that what takes the focus
 * stays above it: its height is kept as the scroll padding of the page. It is measured as soon as
 * what is in the notice changes, as a key may be pressed before the browser draws it, and again
 * whenever its height changes.
 */
function useRoomAtTheFoot(panel: RefObject<HTMLDivElement | null>) {
  // After every change of the notice, so with no list of what it depends on.
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) {
      return;
    }
    const root = document.documentElement;
    const makeRoom = () => {
      const { offsetHeight } = element;
      root.style.scrollPaddingBlockEnd = offsetHeight ? `${offsetHeight + CLEARANCE}px` : '';
    };
    makeRoom();
    const observer = new ResizeObserver(makeRoom);
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.scrollPaddingBlockEnd = '';
    };
  });
}

/** A new version is ready: the reader carries on until they choose to have it. */
export function NewVersionNotice({ available, held, asked, unsaved, onReload }: NewVersionProps) {
  const { t } = useTranslation();
  // What was put off: that a version is there, or that one asked for cannot come in.
  const notice = held ? `held ${asked}` : 'available';
  const [later, setLater] = useState('');
  const panel = useRef<HTMLDivElement>(null);
  useRoomAtTheFoot(panel);
  return (
    // Always here, so that what appears in it is announced.
    <div ref={panel} aria-live="polite" className="update">
      {(available || held) && later !== notice && (
        <div className="notice">
          <p>{t(held ? 'update.held' : 'update.available')}</p>
          {unsaved && <p>{t('update.unsaved')}</p>}
          <div className="row">
            <button type="button" onClick={onReload}>
              {t('update.reload')}
            </button>
            <button type="button" className="quiet" onClick={() => setLater(notice)}>
              {t('update.later')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** This page is older than what the device runs: nothing more is done with it. */
export function Outdated({
  unsaved,
  onReload,
}: Omit<NewVersionProps, 'available' | 'held' | 'asked'>) {
  const { t } = useTranslation();
  const button = useRef<HTMLButtonElement>(null);
  // Whatever the reader was using is gone with the screen.
  useEffect(() => button.current?.focus(), []);
  return (
    <div className="screen">
      <header className="bar">
        <p className="brand">{t('app.name')}</p>
      </header>
      <main>
        <div className="panel">
          <div role="alert">
            <p>{t('update.replaced')}</p>
            {unsaved && <p>{t('update.unsaved')}</p>}
            <p>{t('update.offline')}</p>
          </div>
          <button type="button" ref={button} onClick={onReload}>
            {t('update.reload')}
          </button>
        </div>
      </main>
    </div>
  );
}
