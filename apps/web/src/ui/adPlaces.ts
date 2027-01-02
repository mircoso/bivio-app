/** Where a book has the adverts of Google, if it may have any. */
import type { GameState } from '@bivio/engine';
import type { Book } from '../books/catalogue';
import { createPacing } from '../support/adPacing';
import { adProvider, asksNotToBeTracked, middleOf, slotAllowed } from '../support/adRules';
import { ADS } from '../support/ads';
import { adsense } from '../support/adsense';
import { adSwitch } from '../support/adSwitch';

export type Place = 'book' | 'page' | 'ending';

/**
 * Whether a book may have adverts of Google at all. Never a book of pictures, nor any book in a
 * browser that asks not to be tracked: there Google is not even asked.
 */
export const mayHave = (book: Book, place: Place) =>
  adProvider() === 'adsense' &&
  ADS.slots[place].enabled &&
  !asksNotToBeTracked() &&
  book.story.layout !== 'picture' &&
  slotAllowed(book.story.audience?.minAge ?? null);

/**
 * For the whole of a visit, whichever books are read in it. The configuration is read later, so that
 * nothing of it is left in a build without adverts.
 */
export const pacing = /* @__PURE__ */ createPacing(() => ADS.page.every);

/**
 * Before which paragraph of a page an advert goes, or null. Only a page of choices has one, as any
 * other is drawn again at each throw of the dice, and never one with a picture.
 */
export function adInPage(
  book: Book,
  state: GameState,
  paragraphs: readonly string[],
): number | null {
  if (!mayHave(book, 'page')) {
    return null;
  }
  return pacing.place(state, `${book.id}/${state.sectionId}`, () => {
    const section = book.story.sections[state.sectionId];
    return section?.type === 'choices' &&
      !section.image &&
      navigator.onLine &&
      adsense.state() === 'ready' &&
      adSwitch.state() === 'on'
      ? middleOf(paragraphs, ADS.page.minWords)
      : null;
  });
}
