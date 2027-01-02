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
import { ageTreatment, trying } from '../support/adRules';
import { ADS } from '../support/ads';
import { adsense } from '../support/adsense';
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

function AdUnit({ kind: place, book }: { kind: Place; book: Book }) {
  const t = useAdTexts();
  const labelId = useId();
  const { lost } = useNetwork();
  const script = useSyncExternalStore(adsense.subscribe, adsense.state);
  const [shape] = useState<keyof typeof SIZES>(() =>
    place === 'page' || window.matchMedia(WIDE).matches ? 'rectangle' : 'banner',
  );
  const box = useRef<HTMLElement>(null);
  const unit = useRef<HTMLModElement>(null);
  const asked = useRef(false);
  /** Nothing has come for it, nor will. */
  const [empty, setEmpty] = useState(false);
  const [gone, setGone] = useState(false);
  const reading = place === 'page';

  // A page that is read has a place only when the script is there already: see `adPlaces.ts`.
  useEffect(() => {
    if (!reading) {
      adsense.load();
    }
  }, [reading]);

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
    if (script !== 'ready' || asked.current || !unit.current) {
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
  }, [script]);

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

  if (gone || (!reading && (empty || script === 'failed'))) {
    return null;
  }
  return (
    <section
      ref={box}
      className="ad-unit for-grown-ups"
      data-place={place}
      data-shape={shape}
      data-hushed={lost || empty || undefined}
      aria-labelledby={labelId}
    >
      <p className="ad-label" id={labelId}>
        {t('label')}
      </p>
      <div className="ad-unit-room">
        <ins
          ref={unit}
          className="adsbygoogle"
          style={{ display: 'inline-block', ...SIZES[shape] }}
          data-ad-client={ADS.adsense.client}
          // The builds for trying have no number to show until there is a real one.
          data-ad-slot={ADS.adsense.slot || '0'}
          // Or on a phone it might still spread over the width of the screen.
          data-full-width-responsive="false"
          data-tag-for-age-treatment={ageTreatment(book.story.audience?.minAge ?? null)}
          data-adtest={trying() ? 'on' : undefined}
        />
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
    () => mayHave(book, kind) && navigator.onLine && adsense.state() !== 'failed',
  );
  const held = useRef<HTMLDivElement>(null);
  useHeldRoom(held);
  return wanted ? (
    <div className="ad-beside">
      <div ref={held}>{children}</div>
      <AdUnit kind={kind} book={book} />
    </div>
  ) : (
    children
  );
}

/** In the middle of a page that is read, where `adInPage` says. */
export const AdInText = ({ book }: { book: Book }) => <AdUnit kind="page" book={book} />;
