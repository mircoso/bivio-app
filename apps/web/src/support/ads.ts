/**
 * Advertising: the one place where it is configured. With the provider `none` the
 * build carries nothing of it: the configuration of the build reads this file.
 *
 * `adsense` adverts are Google's. They are switched on by one value, `AD_SLOT`. While it is empty
 * nothing is ever asked of Google.
 *
 * `house` adverts are the app's own: another of its books, a sponsor's link. They ask nothing of
 * anyone until a reader follows one, so they need no consent.
 *
 * Imports nothing that runs but addresses.
 */
import { DONATE_URL } from './links.ts';

export type AdProvider = 'none' | 'house' | 'adsense';

/** The publisher at AdSense. Not a secret: it is in every page with an advert, and in `ads.txt`. */
export const AD_CLIENT = 'ca-pub-5549664777890806';

/**
 * The number of the display unit made in AdSense, digits alone: one that adapts will do, its sizes
 * are those of `AdUnit.tsx`. Empty, there are no adverts; with a
 * number, the next build has them, the policy that lets them in and the words that say so. README,
 * "Adverts", says what must be ready before.
 */
export const AD_SLOT: string = '';

/**
 * `book` is the page of a book, `page` the middle of a long page of it. Google's adverts are never in
 * the library, whatever is said here.
 */
export type AdSlotName = 'library' | 'book' | 'page' | 'ending';

/** An advert that is not of a book: those are made from the books of the library. */
export interface HouseAd {
  id: string;
  /** Keys of `ads.<language>.json`. */
  titleKey: string;
  textKey: string;
  /** A picture that comes with the app: never an address of another site. */
  image?: string;
  /** The donation, or a sponsor over https. */
  href: string;
  /** The age from which it may be shown. */
  audience?: { minAge: number };
}

export interface AdsConfiguration {
  provider: AdProvider;
  slots: Record<AdSlotName, { enabled: boolean }>;
  /** When a page that is read has one. */
  page: {
    /** It has more words than these. */
    minWords: number;
    /** One page in so many, at most. */
    every: number;
  };
  adsense: {
    client: string;
    slot: string;
    /** Where the adverts are shown: a copy published elsewhere has none. */
    hosts: readonly string[];
  };
  /** Whether the books of the library are advertised, each with its own title and cover. */
  books: boolean;
  house: HouseAd[];
}

export const ADS: AdsConfiguration = {
  provider: AD_SLOT === '' ? 'none' : 'adsense',
  slots: {
    // Adverts are in books alone.
    library: { enabled: false },
    book: { enabled: true },
    page: { enabled: true },
    ending: { enabled: true },
  },
  page: { minWords: 250, every: 4 },
  adsense: { client: AD_CLIENT, slot: AD_SLOT, hosts: ['bivio.mircoso.com'] },
  books: true,
  house: [
    { id: 'donate', titleKey: 'ad.donate.title', textKey: 'ad.donate.text', href: DONATE_URL },
  ],
};

export interface AdEvent {
  id: string;
  slot: AdSlotName;
}

/**
 * Where a counter of visits would listen to the adverts of the house. By default nothing is counted:
 * `onAdvertShown` is called when an advert is drawn, which does not say it was seen,
 * `onAdvertFollowed` when its link is used.
 */
export const advertHooks = {
  onAdvertShown: (event: AdEvent): void => void event,
  onAdvertFollowed: (event: AdEvent): void => void event,
};
