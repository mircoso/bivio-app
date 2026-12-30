/** What the checker asks of a geographic map. */
import { describe, expect, it } from 'vitest';
import { parseStory } from '../parse';
import { chartImage, point, town } from '../testing/chart';
import { choice, choices, ending } from '../testing/story';
import type { CheckFinding } from './findings';
import { checkStory, MAX_IMAGE_BYTES } from './index';

type Json = Record<string, unknown>;

const keys = [
  'story.title',
  'ending.victory',
  'choice.mill',
  'choice.bridge',
  'choice.wash',
  'choice.cellar',
  'choice.home',
  'choice.back',
  'choice.on',
  'choice.out',
  'section.text',
  'point.square',
  'point.mill',
  'point.tower',
  'point.cellar',
  'map.alt',
];
const texts = Object.fromEntries(keys.map((key) => [key, key]));

/** The test town without what it declares and does not use, which would only add warnings. */
const clean = (overrides: Json = {}) =>
  town({
    stats: {},
    items: {},
    keywords: [],
    secrets: {},
    endings: { victory: { titleKey: 'ending.victory' } },
    ...overrides,
  });

const mapOf = (document: Json) => document.map as { points: Json[]; ways: Json[] } & Json;

function findings(document: Json, locales: Record<string, unknown> = { it: texts }) {
  return checkStory({ story: document, locales, files: { 'images/town.svg': 100 } });
}

const codes = (found: CheckFinding[]) => found.map((f) => `${f.code} ${f.location.path}`);

const withMap = (change: Json) => {
  const document = clean();
  return { ...document, map: { ...mapOf(document), ...change } };
};

describe('the map of a book', () => {
  it('is accepted by the format', () => {
    expect(() => parseStory(clean())).not.toThrow();
    expect(findings(clean())).toEqual([]);
  });

  it.each([
    ['a place with no page', { points: [{ ...point('square', 1, 1), sections: [] }] }],
    ['a way between three places', { ways: [{ between: ['square', 'mill', 'tower'] }] }],
    ['a picture of no size', { image: { ...chartImage, width: 0 } }],
    ['no places', { points: [] }],
    ['an unknown member', { zoom: 2 }],
    [
      'a closure shown nowhere',
      { ways: [{ between: ['square', 'mill'], closed: { seenIn: [] } }] },
    ],
  ])('refuses %s', (_label, change) => {
    expect(codes(findings(withMap(change)))).toContainEqual(
      expect.stringMatching(/^invalid-story/),
    );
  });

  it('has its places on pages that exist', () => {
    const points = [...(mapOf(clean()).points as Json[]), point('well', 10, 10, ['nowhere'])];
    const found = findings(withMap({ points }), { it: { ...texts, 'point.well': 'w' } });

    expect(codes(found)).toContain('broken-reference map.points.4.sections.0');
  });

  it('shows a closure on pages that exist, and asks only of names that are declared', () => {
    const ways = [
      {
        between: ['square', 'mill'],
        closed: { seenIn: ['nowhere'], while: { type: 'keyword', keyword: 'unheard' } },
      },
    ];

    expect(codes(findings(withMap({ ways })))).toEqual(
      expect.arrayContaining([
        'broken-reference map.ways.0.closed.seenIn.0',
        'broken-reference map.ways.0.closed.while.keyword',
      ]),
    );
  });

  it('has ways between places that exist', () => {
    const found = findings(withMap({ ways: [{ between: ['square', 'well'] }] }));

    expect(codes(found)).toContain('broken-reference map.ways.0.between.1');
  });

  it('refuses two places of one name, and a page in two places', () => {
    const points = [
      point('square', 400, 300, ['start', 'washed']),
      point('mill', 100, 100),
      point('mill', 120, 100, ['tower']),
      point('cellar', 400, 550, ['cellar', 'start']),
    ];
    const found = findings(withMap({ points, ways: [] }), {
      it: Object.fromEntries(Object.entries(texts).filter(([key]) => key !== 'point.tower')),
    });

    expect(codes(found)).toEqual(
      expect.arrayContaining([
        'duplicate-name map.points.2.id',
        'section-in-two-points map.points.3.sections.1',
      ]),
    );
  });

  it.each([
    ['left', -1, 0],
    ['above', 0, -1],
    ['right', 801, 0],
    ['below', 0, 601],
  ])('refuses a place %s of the picture', (_label, x, y) => {
    const points = mapOf(clean()).points.map((one, i) => (i === 1 ? { ...one, x, y } : one));

    expect(codes(findings(withMap({ points })))).toEqual(['point-outside-map map.points.1']);
  });

  it('accepts a place on the very edge', () => {
    const points = mapOf(clean()).points.map((one, i) =>
      i === 1 ? { ...one, x: 800, y: 600 } : one,
    );

    expect(findings(withMap({ points }))).toEqual([]);
  });

  it('refuses a way from a place to itself, and the same way twice', () => {
    const ways = [
      { between: ['square', 'square'] },
      { between: ['square', 'mill'] },
      { between: ['mill', 'square'] },
    ];

    expect(codes(findings(withMap({ ways })))).toEqual([
      'way-to-itself map.ways.0',
      'duplicate-way map.ways.2',
    ]);
  });

  it('refuses a first visit in a closure: it is about a page', () => {
    const ways = [
      {
        between: ['square', 'mill'],
        closed: { seenIn: ['mill'], while: { type: 'not', condition: { type: 'firstVisit' } } },
      },
    ];

    expect(codes(findings(withMap({ ways })))).toEqual([
      'first-visit-in-map map.ways.0.closed.while.condition',
    ]);
  });

  it('looks at the conditions of a closure like at any other', () => {
    const ways = [
      {
        between: ['square', 'mill'],
        closed: {
          seenIn: ['mill'],
          while: { type: 'day', atLeast: 5, atMost: 1 },
        },
      },
    ];

    expect(codes(findings(withMap({ ways })))).toContain(
      'impossible-interval map.ways.0.closed.while',
    );
  });

  it('counts a keyword a closure reads as used', () => {
    const document = clean({ keywords: ['drained'] });
    const ways = [
      {
        between: ['square', 'mill'],
        closed: { seenIn: ['mill'], while: { type: 'keyword', keyword: 'drained' } },
      },
    ];
    const set = {
      ...(document.sections as Json),
      cellar: choices([
        choice('out', 'start', { effects: [{ type: 'addKeyword', keyword: 'drained' }] }),
      ]),
    };

    const found = findings({ ...document, sections: set, map: { ...mapOf(document), ways } });

    expect(found).toEqual([]);
  });

  it('asks for the name of each place and the text of the picture in every language', () => {
    const missing = Object.fromEntries(
      Object.entries(texts).filter(([key]) => !['point.mill', 'map.alt'].includes(key)),
    );

    const found = findings(clean(), { it: texts, en: missing });

    expect(found.filter((f) => f.code === 'missing-text-key').map((f) => f.details.usedAt)).toEqual(
      ['map.image.altKey', 'map.points.1.nameKey'],
    );
  });

  it('holds its picture to the limits of any other', () => {
    const big = checkStory({
      story: clean(),
      locales: { it: texts },
      files: { 'images/town.svg': MAX_IMAGE_BYTES + 1 },
    });
    const absent = checkStory({ story: clean(), locales: { it: texts }, files: {} });

    expect(codes(big)).toEqual(['image-too-large map.image.src']);
    expect(codes(absent)).toEqual(['missing-image map.image.src']);
  });

  it('warns of a page one can turn back from on both sides: the map would call it crossed', () => {
    const shared = clean({
      sections: {
        start: choices([choice('over', 'ford'), choice('mill', 'mill')]),
        mill: choices([choice('over', 'ford'), choice('home', 'home')]),
        ford: choices([choice('square', 'start'), choice('mill', 'mill')]),
        home: ending('victory'),
      },
    });
    const points = [
      point('square', 400, 300, ['start']),
      point('mill', 100, 100, ['mill', 'home']),
    ];
    const map = { ...mapOf(shared), points, ways: [{ between: ['square', 'mill'] }] };

    const found = findings({ ...shared, map }).filter(({ code }) => code === 'ambiguous-way');

    expect(codes(found)).toEqual(['ambiguous-way sections.ford']);
  });

  it('warns of pages shared by ways the map cannot tell apart', () => {
    const shared = clean({
      sections: {
        start: choices([choice('over', 'ford'), choice('mill', 'mill')]),
        mill: choices([choice('over', 'ford')]),
        ford: choices([choice('tower', 'tower'), choice('cellar', 'cellar')]),
        tower: ending('victory'),
        cellar: ending('victory'),
      },
    });
    const points = [
      point('square', 400, 300, ['start']),
      point('mill', 100, 100),
      point('tower', 700, 100),
      point('cellar', 400, 550),
    ];

    const found = checkStory({
      story: {
        ...shared,
        map: { ...mapOf(shared), points, ways: [{ between: ['square', 'tower'] }] },
      },
      locales: {
        it: {
          'story.title': 't',
          'ending.victory': 'v',
          'choice.over': 'o',
          'choice.mill': 'm',
          'choice.tower': 't',
          'choice.cellar': 'c',
          'section.text': 's',
          'point.square': 'q',
          'point.mill': 'm',
          'point.tower': 't',
          'point.cellar': 'c',
          'map.alt': 'a',
        },
      },
    });

    expect(codes(found)).toEqual(['ambiguous-way sections.ford']);
    expect(found[0]?.level).toBe('warning');
  });
});

describe('the measures of the map against its picture', () => {
  const measured = (size: { width: number; height: number } | null) =>
    codes(
      checkStory({
        story: clean(),
        locales: { it: texts },
        files: { 'images/town.svg': 100 },
        pictureSizes: { 'images/town.svg': size },
      }),
    );

  it.each([
    ['the same', 800, 600],
    ['larger in the same proportions', 1600, 1200],
    ['off by a rounding', 1067, 800],
  ])('accepts a picture %s', (_label, width, height) => {
    expect(measured({ width, height })).toEqual([]);
  });

  it.each([
    ['taller', 800, 900],
    ['wider', 6000, 600],
  ])('refuses a picture %s than the map says', (_label, width, height) => {
    expect(measured({ width, height })).toEqual(['map-picture-proportions map.image']);
  });

  it('says when the measures of the picture cannot be read', () => {
    expect(measured(null)).toEqual(['map-picture-unmeasured map.image.src']);
  });

  it('asks nothing of a picture that is not there', () => {
    expect(
      codes(checkStory({ story: clean(), locales: { it: texts }, files: {}, pictureSizes: {} })),
    ).toEqual(['missing-image map.image.src']);
  });
});
