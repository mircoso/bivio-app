/** Whether an advert may be somewhere, and which. */
import { ADS, type AdProvider, type AdsConfiguration, type AdSlotName, type HouseAd } from './ads';
import { DONATE_URL, OUTSIDE } from './links';

/** Under this age there is no advertising. */
const GROWN = 14;

/** The builds for development and tests may be asked to switch adverts on or off: `?ads=house`. */
export function adProvider(): AdProvider {
  if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') {
    const asked = new URLSearchParams(window.location.search).get('ads');
    if (asked === 'house' || asked === 'none') {
      return asked;
    }
    return __ADS_OF_RUN__ ?? ADS.provider;
  }
  return ADS.provider;
}

/**
 * The age of a context is that of its youngest reader, as far as it is known: null is everybody,
 * children included.
 */
export const slotAllowed = (age: number | null): boolean => age !== null && age >= GROWN;

export type AdKind = 'book' | 'donation' | 'sponsor';

export interface AdvertisedBook {
  id: string;
  story: { audience?: { minAge: number } | undefined };
}

/**
 * The age of the library: none unless every book listed says it is for grown readers. Then it is
 * the one the reader has filtered by, or that of the youngest book listed.
 */
export function libraryAge(
  listed: readonly AdvertisedBook[],
  filtered: number | null,
): number | null {
  const ages = listed.map((book) => book.story.audience?.minAge ?? 0);
  if (ages.length === 0 || !ages.every(slotAllowed)) {
    return null;
  }
  return filtered ?? Math.min(...ages);
}

export interface AdContext<B extends AdvertisedBook = AdvertisedBook> {
  slot: AdSlotName;
  age: number | null;
  /** The book the reader has just finished. */
  finished?: string | undefined;
  /** All the books of the library: any of them may be advertised. */
  books: readonly B[];
  /** The reader has asked never to be invited to donate. */
  refused: boolean;
}

export type Chosen<B extends AdvertisedBook = AdvertisedBook> =
  { kind: 'book'; id: string; book: B } | { kind: 'donation' | 'sponsor'; id: string; ad: HouseAd };

/** A picture by its path alone is one of the app. */
const ofTheApp = (address: string) => !/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(address);

function configured<B extends AdvertisedBook>(
  ad: HouseAd,
  { slot, age, refused }: AdContext<B>,
): Chosen<B> | null {
  if ((ad.audience?.minAge ?? 0) > (age ?? 0)) {
    return null;
  }
  if (ad.image !== undefined && !ofTheApp(ad.image)) {
    return null;
  }
  if (ad.href === DONATE_URL) {
    // An ending has the invitation of its own, with its own limits.
    return slot === 'library' && !refused ? { kind: 'donation', id: ad.id, ad } : null;
  }
  return ad.href.startsWith('https://') ? { kind: 'sponsor', id: ad.id, ad } : null;
}

/** A book that declares no age is for everybody: it may be named anywhere. */
const ofBooks = <B extends AdvertisedBook>({ age, finished, books }: AdContext<B>): Chosen<B>[] =>
  books
    .filter(({ id, story }) => id !== finished && (story.audience?.minAge ?? 0) <= (age ?? 0))
    .map((book) => ({ kind: 'book', id: book.id, book }));

/** Takes turns by the number of the visit: nothing is kept of the reader to choose. */
export function chooseAd<B extends AdvertisedBook>(
  { books, house }: Pick<AdsConfiguration, 'books' | 'house'>,
  context: AdContext<B>,
  visit: number,
): Chosen<B> | null {
  if (!slotAllowed(context.age)) {
    return null;
  }
  const may = [
    ...(books ? ofBooks(context) : []),
    ...house.flatMap((ad) => configured<B>(ad, context) ?? []),
  ];
  // The two places of a visit do not show the same one when there is a choice.
  return may[(visit + (context.slot === 'ending' ? 1 : 0)) % may.length] ?? null;
}

/** A function: nothing of it is left in a build without adverts. */
export function linkAttributes(kind: AdKind) {
  if (kind === 'book') {
    return {};
  }
  return kind === 'sponsor' ? { ...OUTSIDE, rel: `${OUTSIDE.rel} sponsored` } : OUTSIDE;
}
