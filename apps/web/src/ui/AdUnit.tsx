/**
 * The places of Google's adverts. Each has a size of its own from the start, which Google does not
 * choose, so that nothing moves when an advert arrives.
 */
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import type { Book } from '../books/catalogue';
import { trying } from '../support/adRules';
import { ADS } from '../support/ads';
import { adsense } from '../support/adsense';
import { adSwitch } from '../support/adSwitch';
import { mayHave, type Place } from './adPlaces';
import { useAdTexts } from './useAdTexts';
import { useNetwork } from './useNetwork';
import './adSlot.css';

/** From here on there is a column beside the text: the same width as in the styles. */
const WIDE = '(min-width: 60rem)';

/**
 * A unit that adapts, held to a size: as wide as it may be up to a limit, with a height of its own,
 * and with no `data-ad-format`. It is among the changes to the code that Google lets one make:
 * https://support.google.com/adsense/answer/9183363. Said on the element itself, as a size given by a
 * style sheet apart is not supported.
 */
const SIZES = {
  banner: { width: '100%', maxWidth: '320px', height: '100px' },
  rectangle: { width: '100%', maxWidth: '300px', height: '250px' },
} satisfies Record<string, CSSProperties>;

const isHidden = (element: Element) => getComputedStyle(element).display === 'none';

function AdUnit({ kind: place }: { kind: Place }) {
  const t = useAdTexts();
  const labelId = useId();
  const { lost } = useNetwork();
  const script = useSyncExternalStore(adsense.subscribe, adsense.state);
  const allowed = useSyncExternalStore(adSwitch.subscribe, adSwitch.state);
  const [shape] = useState<keyof typeof SIZES>(() =>
    place === 'page' || window.matchMedia(WIDE).matches ? 'rectangle' : 'banner',
  );
  const box = useRef<HTMLElement>(null);
  const unit = useRef<HTMLModElement>(null);
  const asked = useRef(false);
  /** Nothing has come for it, nor will. */
  const [empty, setEmpty] = useState(false);
  const [gone, setGone] = useState(false);
  /** The author has switched the adverts off: none comes back to this screen. */
  const [stopped, setStopped] = useState(false);
  if (allowed === 'off' && !stopped) {
    setStopped(true);
    setEmpty(true);
  }
  const reading = place === 'page';
  const over = gone || (!reading && (empty || script === 'failed'));

  useEffect(() => (over ? undefined : adSwitch.watch()), [over]);

  // A page that is read has a place only when the script is there already: see `adPlaces.ts`.
  useEffect(() => {
    if (!reading && allowed === 'on') {
      adsense.load();
    }
  }, [reading, allowed]);

  useEffect(() => {
    const element = unit.current;
    if (!element) {
      return;
    }
    const answer = new MutationObserver(() => {
      if (element.dataset.adStatus === 'unfilled') {
        setEmpty(true);
      }
    });
    answer.observe(element, { attributeFilter: ['data-ad-status'] });
    // What blocks adverts may let the script through and hide what it is for.
    const size = new ResizeObserver(() => {
      // One that Google has left empty may be hidden by Google.
      if (isHidden(element) && element.dataset.adStatus !== 'unfilled') {
        setEmpty(true);
        adsense.block();
      }
    });
    size.observe(element);
    return () => {
      answer.disconnect();
      size.disconnect();
    };
  }, []);

  useEffect(() => {
    if (script !== 'ready' || allowed !== 'on' || asked.current || !unit.current) {
      return;
    }
    asked.current = true;
    if (isHidden(unit.current)) {
      adsense.block();
      return;
    }
    try {
      (window.adsbygoogle ??= [] as object[]).push({});
    } catch (error) {
      console.warn('The advert cannot be had', error);
      adsense.block();
    }
  }, [script, allowed]);

  // Under the eyes of who reads, the room stays: it is given back once it is further down.
  useEffect(() => {
    if (!empty || !reading || !box.current) {
      return;
    }
    const sight = new IntersectionObserver(([seen]) => {
      if (seen && !seen.isIntersecting && seen.boundingClientRect.top > 0) {
        setGone(true);
      }
    });
    sight.observe(box.current);
    return () => sight.disconnect();
  }, [empty, reading]);

  if (over) {
    return null;
  }
  return (
    <section
      ref={box}
      className="ad-unit for-grown-ups"
      data-place={place}
      data-shape={shape}
      data-hushed={lost || empty || allowed !== 'on' || undefined}
      aria-labelledby={labelId}
    >
      <p className="ad-label" id={labelId}>
        {t('label')}
      </p>
      <div className="ad-unit-room">
        {/* One that is switched off may be doing harm: it is not only hidden. */}
        {!stopped && (
          <ins
            ref={unit}
            className="adsbygoogle"
            style={{ display: 'inline-block', ...SIZES[shape] }}
            data-ad-client={ADS.adsense.client}
            // The builds for trying have no number to show until there is a real one.
            data-ad-slot={ADS.adsense.slot || '0'}
            // Or on a phone it might still spread over the width of the screen.
            data-full-width-responsive="false"
            data-adtest={trying() ? 'on' : undefined}
          />
        )}
      </div>
    </section>
  );
}

/**
 * What stands above an advert never gives back the room it has had, for as long as the advert is
 * there (see the styles): closing something would bring the advert under the finger that closed it.
 */
function useHeldRoom(content: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const element = content.current;
    if (!element) {
      return;
    }
    let width = 0;
    let most = 0;
    const observer = new ResizeObserver(() => {
      const now = element.getBoundingClientRect();
      if (now.width !== width) {
        // Another screen, as when a phone is turned: what it held was for the one before.
        width = now.width;
        most = 0;
        element.style.removeProperty('--held');
      }
      const { height } = element.getBoundingClientRect();
      if (height > most) {
        most = height;
        element.style.setProperty('--held', `${height}px`);
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [content]);
}

export interface AdBesideProps {
  /** Which of the places outside the text. */
  kind: 'book' | 'ending';
  book: Book;
  children: ReactNode;
}

/**
 * Something with an advert after it, or beside it on a wide screen. Whether there is one is decided
 * as it is drawn; from then on what it holds keeps its place, whatever becomes of the advert.
 */
export function AdBeside({ kind, book, children }: AdBesideProps) {
  const [wanted] = useState(
    () =>
      mayHave(book, kind) &&
      navigator.onLine &&
      adsense.state() !== 'failed' &&
      adSwitch.state() !== 'off',
  );
  const held = useRef<HTMLDivElement>(null);
  useHeldRoom(held);
  return wanted ? (
    <div className="ad-beside">
      <div ref={held}>{children}</div>
      <AdUnit kind={kind} />
    </div>
  ) : (
    children
  );
}

/**
 * Keeps the author's switch known while a book with adverts is read: whether a page has one is decided
 * as it is drawn, with no time to ask.
 */
export function AdWatch({ book }: { book: Book }) {
  const script = useSyncExternalStore(adsense.subscribe, adsense.state);
  const wanted = script === 'ready' && mayHave(book, 'page');
  useEffect(() => (wanted ? adSwitch.watch() : undefined), [wanted]);
  return null;
}

/** In the middle of a page that is read, where `adInPage` says. */
export const AdInText = () => <AdUnit kind="page" />;
