/**
 * Advertising: the one place where it is configured. With the provider `none`, as published, the
 * build carries nothing of it: the configuration of the build reads this file.
 *
 * `house` adverts are the app's own: another of its books, the donation, a sponsor's link. They ask
 * nothing of anyone until a reader follows one, so they need no consent. A provider of another
 * party would need consent first, and its identifiers are never written here, nor anywhere in the
 * sources, which are public: they belong to the settings of who publishes.
 *
 * Imports nothing that runs but addresses.
 */
import { DONATE_URL } from './links.ts';

export type AdProvider = 'none' | 'house';

export type AdSlotName = 'library' | 'ending';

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
  /** Whether the books of the library are advertised, each with its own title and cover. */
  books: boolean;
  house: HouseAd[];
}

export const ADS: AdsConfiguration = {
  provider: 'none',
  slots: { library: { enabled: true }, ending: { enabled: true } },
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
 * Where a counter of visits would listen. By default nothing is counted: `onAdvertShown` is called
 * when an advert is drawn, which does not say it was seen, `onAdvertFollowed` when its link is used.
 */
export const advertHooks = {
  onAdvertShown: (event: AdEvent): void => void event,
  onAdvertFollowed: (event: AdEvent): void => void event,
};
