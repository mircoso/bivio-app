/**
 * The place of an advert of the house: decides whether there is one and keeps its room. What is drawn in it is
 * brought apart, and only then.
 */
import { useEffect, useState, type ComponentType } from 'react';
import type { Listing } from '../books/listing';
import { browserKeyValueStore } from '../platform/storage';
import { ADS } from '../support/ads';
import { adProvider, chooseAd } from '../support/adRules';
import { donationRefused } from '../support/donation';
import type { HouseAdProps } from './HouseAd';
import { useNetwork } from './useNetwork';
import './adSlot.css';

/** Taken once from the clock: the same for the whole of a visit, and nothing kept for it. */
const visit = () => Math.floor(performance.timeOrigin / 1000);

export interface AdSlotProps {
  /** Which of the two places. */
  kind: HouseAdProps['slot'];
  age: number | null;
  finished?: string;
  books: readonly Listing[];
}

export function AdSlot({ kind: slot, age, finished, books }: AdSlotProps) {
  const { arrived, lost } = useNetwork();
  const [Content, setContent] = useState<ComponentType<HouseAdProps> | null>(null);
  const chosen =
    arrived && adProvider() === 'house' && ADS.slots[slot].enabled
      ? chooseAd(
          ADS,
          {
            slot,
            age,
            finished,
            // One that waits is not to be offered, not even to its administrator.
            books: books.filter(({ waiting }) => !waiting),
            refused: donationRefused(browserKeyValueStore()),
          },
          visit(),
        )
      : null;
  const wanted = chosen !== null;

  useEffect(() => {
    if (!wanted) {
      return;
    }
    let current = true;
    import('./HouseAd').then(
      (module) => current && setContent(() => module.HouseAd),
      // The room stays empty.
      (error: unknown) => console.warn('The advert cannot be had', error),
    );
    return () => {
      current = false;
    };
  }, [wanted]);

  if (!chosen) {
    return null;
  }
  const Room = slot === 'library' ? 'li' : 'div';
  return (
    <Room className={`ad-slot ad-${slot} for-grown-ups`}>
      {/* The room is inside, so that its height can follow the width it is given. */}
      <div className="ad-room" data-offline={lost || undefined}>
        {Content && <Content key={chosen.id} chosen={chosen} slot={slot} />}
      </div>
    </Room>
  );
}
