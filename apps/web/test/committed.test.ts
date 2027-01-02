/**
 * What is committed is what is published: the adverts of Google are switched on by the number of a
 * unit and by nothing else, those of the house by deciding it here too, never by a value left behind.
 */
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { AD_CLIENT, AD_SLOT, ADS } from '../src/support/ads';
import english from '../src/locales/en.json';
import italian from '../src/locales/it.json';

// Read as the module is loaded: before each test the setup forces the value the tests start from.
const committed = ADS.provider;

describe('the configuration as committed', () => {
  // `build/house-state.ts` says when the run is the one with adverts switched on.
  it.skipIf(process.env.BIVIO_ADS === 'house')(
    'has no adverts without the number of a unit',
    () => {
      expect(committed).toBe(AD_SLOT === '' ? 'none' : 'adsense');
      expect(AD_SLOT).toMatch(/^\d*$/);
      expect(AD_CLIENT).toMatch(/^ca-pub-\d{16}$/);
    },
  );

  it('has them in books alone, and seldom in the pages that are read', () => {
    expect(ADS.slots.library.enabled).toBe(false);
    expect(ADS.page).toEqual({ minWords: 250, every: 4 });
  });

  // Whichever way they are: the same words are published with adverts and without.
  it('never says that the app has no advertising', () => {
    for (const texts of [italian, english]) {
      expect(JSON.stringify(texts)).not.toMatch(
        /senza (pubblicità|annunci)|(has|with) no adv|without adv|ad-free/i,
      );
    }
    expect(italian.support.invite).toMatch(/^Bivio è gratuito\. Se il libro/);
    expect(english.support.invite).toMatch(/^Bivio is free\. If you enjoyed/);
  });
});
