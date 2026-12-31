// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ADS, type HouseAd } from './ads';
import { adTexts } from './adTexts';
import { chooseAd, libraryAge, linkAttributes, slotAllowed, type AdContext } from './adRules';
import { DONATE_URL } from './links';

const book = (id: string, minAge?: number) => ({
  id,
  story: minAge === undefined ? {} : { audience: { minAge } },
});
const donation: HouseAd = { id: 'give', titleKey: 't', textKey: 'x', href: DONATE_URL };
const sponsor: HouseAd = {
  id: 'shop',
  titleKey: 't',
  textKey: 'x',
  href: 'https://sponsor.example/page',
};

const books = [book('fable', 6), book('saga', 14), book('crime', 18), book('anyone')];
const library: AdContext = { slot: 'library', age: 14, books, refused: false };
const ending: AdContext = { slot: 'ending', age: 14, finished: 'saga', books, refused: false };

const only = (...house: HouseAd[]) => ({ books: false, house });
const ofBooks = { books: true, house: [] };
const chosen = (ads: { books: boolean; house: HouseAd[] }, context: AdContext) => [
  ...new Set([0, 1, 2, 3, 4, 5, 6, 7].map((visit) => chooseAd(ads, context, visit)?.id)),
];

describe('where an advert may be', () => {
  it('is only where the youngest reader of the context is 14 or older', () => {
    expect([14, 16, 18].map(slotAllowed)).toEqual([true, true, true]);
    // No age said is everybody, children included.
    expect([null, 3, 10, 12, 13].map(slotAllowed)).toEqual([false, false, false, false, false]);
  });

  it('is in the library only when every book listed says it is for 14 and up', () => {
    expect(libraryAge([book('saga', 14), book('crime', 18)], null)).toBe(14);
    expect(libraryAge([book('crime', 18)], null)).toBe(18);
    expect(libraryAge([book('crime', 18)], 14)).toBe(14);
    expect(libraryAge([book('saga', 14), book('fable', 6)], null)).toBeNull();
    expect(libraryAge([book('saga', 14), book('anyone')], null)).toBeNull();
    expect(libraryAge([], 14)).toBeNull();
  });

  it('has nothing chosen for it in a context for children', () => {
    expect(chooseAd(only(sponsor), { ...ending, age: 12 }, 0)).toBeNull();
    expect(chooseAd(only(donation), { ...library, age: null }, 0)).toBeNull();
  });
});

describe('which advert is shown', () => {
  it('takes turns among those that may be, the same one for the whole of a visit', () => {
    const ads = { books: false, house: [donation, sponsor] };
    expect([0, 1, 2, 3].map((visit) => chooseAd(ads, library, visit)?.id)).toEqual([
      'give',
      'shop',
      'give',
      'shop',
    ]);
    expect(chooseAd(ads, library, 7)).toEqual(chooseAd(ads, library, 7));
  });

  it('can be any other book of the library, never the one just finished', () => {
    expect(chosen(ofBooks, ending).sort()).toEqual(['anyone', 'fable']);
    expect(chooseAd({ books: true, house: [] }, { ...ending, books: [book('saga', 14)] }, 0)).toBe(
      null,
    );
  });

  it.each([
    ['after a book for 14 and up', ending],
    ['in the library filtered from 14', library],
    [
      'in the library with no filter',
      { ...library, age: libraryAge([book('saga', 14), book('crime', 18)], null) },
    ],
  ])('is never of a book for readers older than those there: %s', (_label, context) => {
    expect(chosen(ofBooks, context)).not.toContain('crime');
  });

  it('may be of a book for older readers where all are that old', () => {
    expect(chosen(ofBooks, { ...ending, age: 18 })).toContain('crime');
  });

  it('leaves out what says it is for readers older than those there', () => {
    const grown = only({ ...sponsor, audience: { minAge: 18 } });
    expect(chooseAd(grown, ending, 0)).toBeNull();
    expect(chooseAd(grown, library, 0)).toBeNull();
    expect(chooseAd(grown, { ...library, age: 18 }, 0)?.id).toBe('shop');
  });

  it('asks for a donation in the library only, and never of who said no', () => {
    expect(chooseAd(only(donation), library, 0)?.id).toBe('give');
    expect(chooseAd(only(donation), { ...library, refused: true }, 0)).toBeNull();
    // An ending has the invitation of its own, with its own limits.
    expect(chooseAd(only(donation), ending, 0)).toBeNull();
  });

  it('leaves out a link or a picture that would ask another site for something unasked', () => {
    for (const href of ['http://sponsor.example', 'javascript:alert(1)', '#/book/fable']) {
      expect(chooseAd(only({ ...sponsor, href }), library, 0), href).toBeNull();
    }
    for (const image of ['https://sponsor.example/a.png', '//sponsor.example/a.png']) {
      expect(chooseAd(only({ ...sponsor, image }), library, 0), image).toBeNull();
    }
    expect(chooseAd(only({ ...sponsor, image: './assets/a.png' }), library, 0)).not.toBeNull();
  });
});

describe('the links of the adverts', () => {
  it('open another site apart, and say which one is paid for', () => {
    expect(linkAttributes('book')).toEqual({});
    expect(linkAttributes('donation')).toEqual({ target: '_blank', rel: 'noopener noreferrer' });
    expect(linkAttributes('sponsor')).toEqual({
      target: '_blank',
      rel: 'noopener noreferrer sponsored',
    });
  });
});

const flat = (texts: object, under = ''): string[] =>
  Object.entries(texts).flatMap(([key, value]) =>
    typeof value === 'string' ? [under + key] : flat(value as object, `${under}${key}.`),
  );

const interfaceLanguages = Object.keys(import.meta.glob('../locales/*.json')).map((path) =>
  path.slice(path.lastIndexOf('/') + 1, -'.json'.length),
);

describe('the texts of the adverts', () => {
  // With adverts on, a language without them would go on saying there is no advertising.
  it('are in every language of the interface, with the same keys', () => {
    expect(interfaceLanguages.length).toBeGreaterThan(1);
    expect(Object.keys(adTexts()).sort()).toEqual(interfaceLanguages.sort());
    for (const language of interfaceLanguages) {
      expect(flat(adTexts()[language] as object).sort(), language).toEqual(
        flat(adTexts().en as object).sort(),
      );
    }
    expect(flat(adTexts().en as object)).toEqual(
      expect.arrayContaining(['without.about.support', 'without.support.invite']),
    );
  });

  it('cover every advert of the configuration', () => {
    const keys = ADS.house.flatMap(({ titleKey, textKey }) => [titleKey, textKey]);
    expect(flat(adTexts().en as object)).toEqual(expect.arrayContaining(keys));
  });
});
