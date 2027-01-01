/** The examples of the author guide are books the checker accepts. */
import { readFileSync } from 'node:fs';
import { reviewStory } from '@bivio/engine/check';
import { describe, expect, it } from 'vitest';

const guide = readFileSync(
  new URL('../../../docs/authoring.md', import.meta.url),
  'utf8',
).replaceAll('\r', '');

/** The JSON block that follows the name of a file in the guide. */
function example(file: string): Record<string, unknown> {
  const at = guide.indexOf(`\`${file}\``);
  const block = at < 0 ? null : /```json\n([\s\S]*?)\n```/.exec(guide.slice(at));
  if (!block?.[1]) {
    throw new Error(`The guide gives no ${file}`);
  }
  return JSON.parse(block[1]) as Record<string, unknown>;
}

type Parts = Record<string, Record<string, unknown>>;
type Shore = { choices: Record<string, unknown>[] };

const folder = 'stories/the-lighthouse';
const errorsOf = (story: unknown, texts: unknown) =>
  reviewStory({ story, locales: { en: texts } }).findings;

describe('the author guide', () => {
  it('gives a small book with nothing to report, and walkthroughs that arrive', () => {
    const review = reviewStory({
      story: example(`${folder}/story.json`),
      locales: { en: example(`${folder}/locales/en.json`) },
      walkthroughs: example(`${folder}/walkthroughs.json`),
    });

    expect(review.findings).toEqual([]);
    expect(review.report?.walkthroughs).toEqual({ passed: 2, total: 2 });
  });

  it('shows a fight and a calendar with every field they need', () => {
    const story = example(`${folder}/story.json`) as unknown as Parts;
    const parts = example('fight-and-calendar.json') as unknown as Parts;
    const sections = { ...story.sections, ...parts.sections } as Record<string, unknown>;
    const shore = sections.shore as Shore;
    const whole = {
      ...story,
      ...parts,
      stats: { ...story.stats, ...parts.stats },
      sections: {
        ...sections,
        shore: {
          ...shore,
          choices: [...shore.choices, { id: 'guard', textKey: 'shore.leave', to: 'guard' }],
        },
      },
    };
    const texts = {
      ...example(`${folder}/locales/en.json`),
      'stat.strength': 'Strength',
      'stat.health': 'Health',
      'enemy.guard': 'A guard',
      'guard.text': 'Someone bars the way.',
      'time.day': 'day',
      'time.night': 'night',
    };

    expect(errorsOf(whole, texts)).toEqual([]);
  });

  it('shows what changes with the page, the clock and the groups of choices', () => {
    const story = example(`${folder}/story.json`) as unknown as Parts;
    const parts = example('places-and-groups.json') as unknown as Parts;
    const whole = { ...story, ...parts, sections: { ...story.sections, ...parts.sections } };
    const texts = {
      ...example(`${folder}/locales/en.json`),
      'group.here': 'Here',
      'group.go': 'Go',
      'time.day': 'day',
      'time.night': 'night',
      'shore.first': 'The tide has just turned.',
      'shore.wait': 'Wait',
      'dusk.text': 'It is dark.',
    };

    const review = reviewStory({
      story: whole,
      locales: { en: texts },
      walkthroughs: example(`${folder}/walkthroughs.json`),
    });

    expect(review.findings).toEqual([]);
    expect(review.report?.walkthroughs).toEqual({ passed: 2, total: 2 });
    expect(review.report?.complete).toBe(true);
  });
});

describe('the days and the numbers of the guide', () => {
  /** The first JSON block of the guide that holds some words. */
  const holding = (words: string) => {
    const blocks = [...guide.matchAll(/```json\n([\s\S]*?)\n```/g)].map(([, block]) => block ?? '');
    return JSON.parse(blocks.find((block) => block.includes(words)) ?? 'null') as object;
  };

  it('are written as the checker asks', () => {
    const coins = { nameKey: 'coins', initial: 8, max: 500, hideMax: true };
    const station = {
      type: 'choices',
      textKey: 'station',
      choices: [
        holding('"showWhen"'),
        { id: 'late', textKey: 'late', to: 'station', effects: [holding('"advanceTo"')] },
        {
          id: 'pay',
          textKey: 'pay',
          to: 'station',
          effects: [{ type: 'setStat', stat: 'coins', value: 7 }],
        },
      ],
    };
    const story = {
      formatVersion: 1,
      id: 'station',
      baseLanguage: 'en',
      titleKey: 'title',
      start: 'name',
      audience: { minAge: 12 },
      stats: { coins },
      variables: { name: { fallbackKey: 'name.nobody' } },
      calendar: {
        slots: ['day', 'night'].map((id) => ({ id, nameKey: `time.${id}` })),
        dayNames: ['day.one', 'day.two'],
        startDate: '1912-10-12',
      },
      endings: { far: { titleKey: 'ending' } },
      sections: {
        name: { type: 'input', textKey: 'ask', variable: 'name', next: { to: 'station' } },
        station,
        train: { type: 'ending', textKey: 'train', ending: 'far' },
      },
    };
    const texts = {
      title: 'A station',
      coins: 'Coins',
      'name.nobody': 'stranger',
      'time.day': 'day',
      'time.night': 'night',
      'day.one': 'The first day',
      'day.two': 'The other day',
      ending: 'Far away',
      ask: 'What is your name?',
      station: 'You have {stat:coins} coins left, {name}.',
      'station.train': 'Take the train',
      'station.noMoney': 'The train costs 8 coins.',
      late: 'Sleep until the twelfth day',
      pay: 'Spend some',
      train: 'The train leaves.',
    };

    // Who has spent the money takes no train: the book of the example goes no further.
    expect(errorsOf(story, texts).map(({ code }) => code)).toEqual(['soft-lock']);
  });
});

describe('the book in chapters of the guide', () => {
  it('is sound, and comes to what the guide says', () => {
    const story = example(`${folder}/story.json`) as unknown as Parts;
    const parts = example('chapters.json') as unknown as Parts;
    const texts = {
      ...example(`${folder}/locales/en.json`),
      'stat.oil': 'Oil',
      'chapter.ashore': 'Ashore',
      'chapter.tower': 'The tower',
      'shore.beg': 'Beg some oil from the neighbours',
      'lantern.text': 'The lamp is cold.',
      'lantern.light': 'Fill it and light it',
      'lantern.watch': 'Wait for the day',
      'dawn.text': 'The day comes, and no boat with it.',
    };

    const { findings, report } = reviewStory({
      story: { ...story, ...parts },
      locales: { en: texts },
    });

    expect(findings).toEqual([]);
    expect(guide).toContain(
      `explored ${report?.states} states in 2 chapters, of at most 1000000 in each (${report?.counted} with`,
    );
    const [ashore, tower] = report?.chapters ?? [];
    expect(guide).toContain(
      `chapter "ashore": started in ${ashore?.entries} state, ${ashore?.states} states (${ashore?.counted} with`,
    );
    expect(guide).toContain(
      `chapter "tower": entered in ${tower?.entries} state, ${tower?.states} states (${tower?.counted} with`,
    );
    expect(tower).toMatchObject({ multiplied: [], apart: ['oil'] });
  });
});

describe('the book for a beginning reader of the guide', () => {
  const small = () => {
    const story = example(`${folder}/story.json`) as unknown as Parts;
    const fields = example('who-it-is-for.json') as unknown as Parts;
    const sections = Object.fromEntries(
      Object.entries(story.sections as Record<string, object>).map(([name, section]) => [
        name,
        { ...section, image: { src: 'images/coast.svg', altKey: 'coast.alt' } },
      ]),
    );
    return { ...story, ...fields, sections };
  };
  const texts = () => ({
    ...example(`${folder}/locales/en.json`),
    'coast.alt': 'A rocky shore with a lighthouse.',
  });

  it('adds fields the checker accepts to the small book', () => {
    const findings = errorsOf(small(), texts());

    expect(findings.filter(({ level }) => level === 'error')).toEqual([]);
    expect(small()).toMatchObject({ layout: 'picture', letters: 'capitals' });
  });
});

describe('the map of the guide', () => {
  it('goes on the small book with nothing to report', () => {
    const story = example(`${folder}/story.json`) as unknown as Parts;
    const map = example('map.json') as unknown as Parts;
    const texts = {
      ...example(`${folder}/locales/en.json`),
      'map.alt': 'A rocky shore with a lighthouse.',
      'point.shore': 'The shore',
      'point.lamp': 'The lamp',
      'point.home': 'Home',
    };

    const review = reviewStory({
      story: { ...story, ...map },
      locales: { en: texts },
      files: { 'images/coast.svg': 1000 },
    });

    expect(review.findings).toEqual([]);
  });
});

describe('the areas of the map of the guide', () => {
  it('go on the map with nothing to report', () => {
    const story = example(`${folder}/story.json`) as unknown as Parts;
    const map = example('map.json') as unknown as Parts;
    const areas = example('map-areas.json') as unknown as Record<string, unknown>;
    const texts = {
      ...example(`${folder}/locales/en.json`),
      'map.alt': 'A rocky shore with a lighthouse.',
      'point.shore': 'The shore',
      'point.lamp': 'The lamp',
      'point.home': 'Home',
      'area.beach': 'The beach',
      'area.tower': 'The tower',
    };

    const review = reviewStory({
      story: { ...story, map: { ...map.map, ...areas } },
      locales: { en: texts },
      files: { 'images/coast.svg': 1000 },
    });

    expect(review.findings).toEqual([]);
    expect(areas).toHaveProperty('areas');
  });
});
