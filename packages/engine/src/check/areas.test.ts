/** What the checker asks of a map drawn by areas. */
import { describe, expect, it } from 'vitest';
import { areaTown, point, town, townAreas } from '../testing/chart';
import { choice, choices, ending } from '../testing/story';
import type { CheckFinding } from './findings';
import { checkStory } from './index';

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
  'area.green',
  'area.west',
  'area.south',
];
const texts = Object.fromEntries(keys.map((key) => [key, key]));

/** The town without what it declares and does not use, which would only add warnings. */
const clean = {
  stats: {},
  items: {},
  keywords: [],
  secrets: {},
  endings: { victory: { titleKey: 'ending.victory' } },
};

const sections = () => town().sections as Json;

function findings(change: Json = {}, overrides: Json = {}, locale: Json = texts) {
  return checkStory({
    story: areaTown(change, { ...clean, ...overrides }),
    locales: { it: locale },
    files: { 'images/town.svg': 100 },
  });
}

const codes = (found: CheckFinding[]) => found.map((f) => `${f.code} ${f.location.path}`);
const levels = (found: CheckFinding[]) => found.map((f) => f.level);

const points = () => (town().map as { points: ReturnType<typeof point>[] }).points;
const moved = (id: string, x: number, y: number) =>
  points().map((one) => (one.id === id ? { ...one, x, y } : one));
const area = (id: string, change: Json) =>
  townAreas.map((one) => (one.id === id ? { ...one, ...change } : one));

describe('the areas of the map of a book', () => {
  it('have nothing to report when each holds the places of its pages', () => {
    expect(findings()).toEqual([]);
  });

  it('have their names in every language', () => {
    const others = Object.fromEntries(Object.entries(texts).filter(([key]) => key !== 'area.west'));

    expect(codes(findings({}, {}, others))).toEqual(['missing-text-key area.west']);
  });

  it.each([
    ['beyond the right edge', { x: 250, y: 400, width: 600, height: 200 }],
    ['beyond the bottom edge', { x: 250, y: 400, width: 300, height: 201 }],
    [
      'before the left edge',
      [
        [-1, 400],
        [550, 400],
        [550, 600],
        [250, 600],
      ],
    ],
  ])('are refused %s of the picture', (_label, shape) => {
    const found = findings({ areas: area('south', { shape }) });

    expect(codes(found)).toContain('area-outside-map map.areas.3.shape');
  });

  it('do not share a page', () => {
    const found = findings({ areas: area('south', { sections: ['cellar', 'mill'] }) });

    expect(codes(found)).toContain('section-in-two-areas map.areas.3.sections.1');
    expect(found[0]?.details).toEqual({ section: 'mill', area: 'west' });
  });

  it('hold every place', () => {
    // The tower is drawn where no area is.
    const found = findings({ points: moved('tower', 400, 700) });

    expect(codes(found)).toContain('point-outside-areas map.points.2');
  });

  it('uncover each place with the pages that are that place', () => {
    // The mill is in the west area, but `washed`, a page of the square, uncovers only the south.
    const areas = townAreas.map((one) => ({
      ...one,
      sections:
        one.id === 'green'
          ? ['start', 'home']
          : one.id === 'south'
            ? ['cellar', 'washed']
            : one.sections,
    }));

    expect(codes(findings({ areas }))).toEqual(['point-not-uncovered map.points.0.sections.1']);
  });

  it('are refused when a page of a place is in none', () => {
    const areas = area('green', { sections: ['start', 'home'] });

    expect(codes(findings({ areas }))).toEqual(['point-not-uncovered map.points.0.sections.1']);
  });

  it('can each be uncovered by some way of playing', () => {
    const attic = {
      id: 'attic',
      shape: { x: 600, y: 450, width: 50, height: 50 },
      sections: ['attic'],
    };
    const found = findings(
      { areas: [...townAreas, attic] },
      { sections: { ...sections(), attic: choices([choice('out', 'start')]) } },
    );

    expect(codes(found)).toEqual([
      'unreachable-section sections.attic',
      'area-never-discovered map.areas.4',
    ]);
  });

  it('are refused when the conditions never let a page of theirs be entered', () => {
    const never = { type: 'all', of: [{ type: 'keyword', keyword: 'key' }] };
    const found = findings(
      {
        areas: [
          ...townAreas,
          { id: 'attic', shape: { x: 600, y: 450, width: 50, height: 50 }, sections: ['attic'] },
        ],
      },
      {
        keywords: ['key'],
        sections: {
          ...sections(),
          start: choices([
            choice('mill', 'mill'),
            choice('bridge', 'bridge'),
            choice('wash', 'washed'),
            choice('cellar', 'cellar'),
            choice('home', 'home'),
            choice('attic', 'attic', { when: never }),
          ]),
          attic: ending('victory'),
        },
      },
      { ...texts, 'choice.attic': 'a' },
    );

    expect(codes(found)).toEqual(
      expect.arrayContaining([
        'section-never-entered sections.attic',
        'area-never-discovered map.areas.4',
      ]),
    );
  });

  it('may touch and cross a little', () => {
    const found = findings({
      areas: area('west', { shape: { x: 0, y: 0, width: 255, height: 400 } }),
    });

    expect(found).toEqual([]);
  });

  it('are pointed out when one covers much of another', () => {
    const found = findings({
      areas: area('west', { shape: { x: 0, y: 0, width: 325, height: 400 } }),
    });

    expect(codes(found)).toEqual(['areas-overlap map.areas.1']);
    expect(levels(found)).toEqual(['warning']);
    expect(found[0]?.details).toEqual({ area: 'west', other: 'green', percent: '25' });
  });

  it('are pointed out when a way is drawn across one that neither end is in', () => {
    // From the mill to the tower, through the square.
    const ways = [{ between: ['mill', 'tower'] }];
    const found = findings({ ways });

    expect(codes(found)).toEqual(['way-leaves-areas map.ways.0']);
    expect(levels(found)).toEqual(['warning']);
  });

  it('accept a way whose points keep within the areas of its ends', () => {
    // By the side the two areas share.
    const ways = [{ between: ['square', 'cellar'], via: [[300, 400]] }];

    expect(findings({ ways })).toEqual([]);
  });

  it('are pointed out when a point of a way leads out of them', () => {
    const ways = [{ between: ['square', 'cellar'], via: [[700, 500]] }];

    expect(codes(findings({ ways }))).toEqual(['way-leaves-areas map.ways.0']);
  });
});

describe('the points of a way', () => {
  it('are within the picture', () => {
    const ways = [
      {
        between: ['square', 'mill'],
        via: [
          [100, 100],
          [-5, 100],
        ],
      },
    ];

    expect(codes(findings({ ways }))).toContain('way-outside-map map.ways.0.via.1');
  });

  it('are within the picture also on a map with no areas', () => {
    const map = town().map as Json;
    const found = checkStory({
      story: town({
        ...clean,
        map: { ...map, ways: [{ between: ['square', 'mill'], via: [[801, 0]] }] },
      }),
      locales: {
        it: Object.fromEntries(Object.entries(texts).filter(([key]) => !key.startsWith('area.'))),
      },
      files: { 'images/town.svg': 100 },
    });

    expect(codes(found)).toEqual(['way-outside-map map.ways.0.via.0']);
  });
});
