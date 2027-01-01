/**
 * The checker and what was added for the reader and the writing of long books: choices hidden for a
 * reason of their own, time that goes on to a moment, numbers in the texts, names of the days.
 */
import { describe, expect, it } from 'vitest';
import { parseStory } from '../parse';
import { plainSearch } from '../testing/plain-search';
import {
  randomStoryInChapters,
  randomStoryWithAdditions,
  randomStoryWithNumbers,
  withLaterAdditions,
} from '../testing/random-story';
import { calendar, choice, choices, ending, rawStory } from '../testing/story';
import { choiceFindings } from './choices';
import { explore, type ExplorationResult } from './explore';
import { graphFindings } from './graph';
import { checkStory, reviewStory } from './index';

type Json = Record<string, unknown>;

const quiet = ['missing-base-locale', 'unused-declaration'];
const findings = (raw: Json, locales: Record<string, unknown> = {}) =>
  checkStory({ story: raw, locales })
    .filter(({ code }) => !quiet.includes(code))
    .map(({ code, location }) => `${code} ${location.path}`);

const bare = { stats: {}, items: {}, secrets: {}, keywords: [], calendar };
const won = { won: ending('victory') };
const wait = (slots = 1) => ({ effects: [{ type: 'advanceTime', slots }] });
const upTo = (day: number, slot?: string) => ({
  effects: [{ type: 'advanceTo', day, ...(slot && { slot }) }],
});
const slot = (name: string) => ({ type: 'timeSlot', slot: name });

describe('a choice hidden for a reason of its own, in the checker', () => {
  const day = (bounds: Json) => ({ type: 'day', ...bounds });

  it('is open only when both its conditions hold', () => {
    const only = (extra: Json) => ({
      start: choices([choice('wait', 'hall', wait()), choice('stay', 'hall')]),
      hall: choices([choice('end', 'won', extra)]),
      ...won,
    });

    // Each condition holds in some game, and they never hold together.
    expect(
      findings(rawStory(only({ showWhen: slot('morning'), when: slot('afternoon') }), bare)),
    ).toEqual(
      expect.arrayContaining([
        'choice-never-available sections.hall.choices.0',
        'no-open-choice sections.hall',
      ]),
    );
    expect(findings(rawStory(only({ showWhen: day({ atLeast: 1 }) }), bare))).toEqual([]);
  });

  // Money has no threshold, so it is followed apart from the states: see `numbers.ts`.
  const hall = (extra: Json) =>
    rawStory(
      {
        inn: choices([
          choice('pay', 'hall', { effects: [{ type: 'changeStat', stat: 'money', by: -5 }] }),
          choice('slip', 'hall'),
        ]),
        hall: choices([choice('end', 'won', extra)]),
        ...won,
      },
      { ...bare, start: 'inn', stats: { money: { nameKey: 'stat.money', initial: 5, max: 9 } } },
    );
  const money = (bounds: Json) => ({ type: 'stat', stat: 'money', ...bounds });

  it.each(['showWhen', 'when'])('may shut in those who have a number, as %s', (field) => {
    expect(findings(hall({ [field]: money({ atMost: 4 }) })).sort()).toEqual([
      'no-open-choice sections.hall',
      'soft-lock sections.hall',
    ]);
  });

  it.each(['showWhen', 'when'])('is open for the others, as %s', (field) => {
    expect(findings(hall({ [field]: money({ atLeast: 1 }) })).sort()).toEqual([
      'no-open-choice sections.hall',
      'soft-lock sections.hall',
    ]);
  });

  it('is not counted on to be there, before the book is played', () => {
    const hall = (...list: unknown[]) =>
      choiceFindings(parseStory(rawStory({ start: choices(list), ...won }, bare))).map(
        ({ code }) => code,
      );
    const am = choice('am', 'won', { showWhen: slot('morning') });

    expect(hall(am)).toEqual(['no-open-choice']);
    expect(
      hall(am, choice('later', 'won', { showWhen: { type: 'not', condition: slot('morning') } })),
    ).toEqual([]);
    expect(hall(am, choice('end', 'won'))).toEqual([]);
  });

  it('is read wherever conditions are', () => {
    const impossible = { showWhen: day({ atLeast: 3, atMost: 2 }) };
    const sections = {
      start: choices([choice('odd', 'won', impossible), choice('end', 'won')]),
      ...won,
    };

    expect(findings(rawStory(sections, bare))).toEqual(
      expect.arrayContaining(['impossible-interval sections.start.choices.0.showWhen']),
    );
  });

  it('asks for what a chapter has left behind', () => {
    const raw = {
      ...rawStory(
        {
          start: choices(
            [
              choice('learn', 'start', { effects: [{ type: 'addKeyword', keyword: 'warned' }] }),
              choice('on', 'dawn'),
            ],
            { chapter: 'one' },
          ),
          dawn: choices(
            [
              choice('ask', 'won', { showWhen: { type: 'keyword', keyword: 'warned' } }),
              choice('end', 'won'),
            ],
            { chapter: 'two' },
          ),
          won: ending('victory', { chapter: 'two' }),
        },
        { ...bare, keywords: ['warned'] },
      ),
      chapters: [
        { id: 'one', titleKey: 't', start: 'start' },
        { id: 'two', titleKey: 't', start: 'dawn' },
      ],
    };

    expect(findings(raw)).toContain('not-carried sections.dawn.choices.0.showWhen');
  });

  it('shows the text of when it is closed only if it is seen closed', () => {
    const closed = (when: Json) =>
      rawStory(
        {
          start: choices([
            choice('wait', 'start', wait()),
            choice('door', 'won', { showWhen: slot('evening'), when, lockedTextKey: 'shut' }),
            choice('end', 'won'),
          ]),
          ...won,
        },
        bare,
      );
    const unread = 'text-never-read sections.start.choices.1.lockedTextKey';

    // Seen in the evening only, when it is open.
    expect(findings(closed({ type: 'not', condition: slot('morning') }))).toContain(unread);
    expect(findings(closed(day({ atLeast: 2 })))).not.toContain(unread);
  });
});

describe('time that goes on to a moment, in the checker', () => {
  it('tells apart the moments before it from those after', () => {
    // Only the slot is asked about, so the two mornings would be alike, but for the coach: on the
    // third day it leaves the time as it is, and the door of the evening stays shut for ever.
    const raw = rawStory(
      {
        start: choices([choice('late', 'coach', upTo(3)), choice('soon', 'coach')]),
        coach: choices([choice('ride', 'inn', upTo(2, 'evening'))]),
        inn: choices([
          choice('sleep', 'won', { when: slot('evening') }),
          choice('stay', 'inn', { when: slot('morning') }),
        ]),
        ...won,
      },
      bare,
    );
    const { findings: found, report } = reviewStory({ story: raw, locales: {} });

    expect(report?.complete).toBe(true);
    expect(
      found.filter(({ code }) => code === 'soft-lock').map(({ details }) => details.actions),
    ).toContain('late > ride');
  });

  it('brings no threshold that is later than all it goes to', () => {
    const bell = (day: number) => [{ id: 'bell', atLeast: { day }, to: 'late' }];
    const raw = (day: number, way: Json) =>
      rawStory(
        {
          start: choices([choice('go', 'start', way), choice('end', 'won')]),
          late: choices([choice('on', 'won')]),
          ...won,
        },
        { ...bare, calendar: { ...calendar, triggers: bell(day) } },
      );

    expect(findings(raw(3, upTo(3)))).toEqual([]);
    expect(findings(raw(4, upTo(3, 'evening')))).toEqual(
      expect.arrayContaining([
        'threshold-never-reached calendar.triggers.0',
        'unreachable-section sections.late',
      ]),
    );
    expect(findings(raw(4, wait()))).toEqual([]);
  });

  it('counts as a way out of the page it leads to, where a threshold waits', () => {
    const raw = rawStory(
      {
        start: choices([choice('knock', 'porch', upTo(2))]),
        porch: choices([choice('again', 'porch')]),
        late: choices([choice('on', 'won')]),
        ...won,
      },
      {
        ...bare,
        calendar: { ...calendar, triggers: [{ id: 'bell', atLeast: { day: 2 }, to: 'late' }] },
      },
    );

    expect(findings(raw)).toEqual(['choice-never-available sections.porch.choices.0']);
  });

  it('may set off the only way to an ending, whether on leaving a page or on entering one', () => {
    const late = { id: 'bell', atLeast: { day: 2 }, to: 'won' };
    const round = (extra: Json, entering: Json) =>
      parseStory(
        rawStory(
          {
            start: choices([choice('on', 'hall', extra)]),
            hall: { ...choices([choice('back', 'start')]), ...entering },
            ...won,
          },
          { ...bare, calendar: { ...calendar, triggers: [late] } },
        ),
      );

    // Said before the book is played, so it must be right also when the exploration stops.
    expect(graphFindings(round(upTo(2), {}))).toEqual([]);
    expect(graphFindings(round({}, { onEnter: upTo(2).effects }))).toEqual([]);
    expect(
      graphFindings(round({}, {})).map(({ code, location }) => `${code} ${location.path}`),
    ).toContain('no-way-to-ending sections.start');
  });

  it('can be a year away without the exploration getting lost in it', () => {
    const raw = rawStory(
      {
        start: choices([choice('year', 'start', upTo(366, 'evening')), choice('wait', 'hall')]),
        hall: choices([
          choice('end', 'won'),
          choice('late', 'won', { when: { type: 'day', atLeast: 366 } }),
        ]),
        ...won,
      },
      bare,
    );

    expect(findings(raw)).toEqual([]);
  });
});

const list = (names: Iterable<string>) => [...names].sort();
const verdict = ({
  findings: found,
  counted,
  complete,
  entered,
  open,
  shut,
}: ExplorationResult) => ({
  findings: list(found.map(({ level, code, location }) => `${level} ${code} ${location.path}`)),
  counted,
  complete,
  entered: list(entered),
  open: list(open),
  shut: list(shut),
});

describe('random stories with both', () => {
  it('are explored as a plain search of the engine finds them', () => {
    const seen = { compared: 0, locks: 0, shut: 0 };
    for (let seed = 500_001; seed <= 500_900; seed += 1) {
      const raw =
        seed % 2 === 0
          ? randomStoryInChapters(seed)
          : randomStoryWithAdditions(seed, 5 + (seed % 5));
      const story = parseStory(withLaterAdditions(raw, seed));
      const whole = plainSearch(story, 20_000);
      if (!whole) {
        continue;
      }
      const result = explore(story, 1_000_000, new Set());
      const at = `seed ${seed}`;
      const paths = (code: string) =>
        result.findings.filter((found) => found.code === code).map((found) => found.location.path);

      expect(result.complete, at).toBe(true);
      expect(list(result.entered), at).toEqual(list(whole.entered));
      expect(list(result.open), at).toEqual(list(whole.open));
      expect(list(paths('soft-lock')), at).toEqual(
        list([...whole.locked].map((name) => `sections.${name}`)),
      );
      for (const path of paths('threshold-never-reached')) {
        expect(whole.due.has(Number(path.split('.').at(-1))), at).toBe(false);
      }
      seen.compared += 1;
      seen.locks += whole.locked.size > 0 ? 1 : 0;
      seen.shut += result.shut.size > 0 ? 1 : 0;
    }
    expect(seen.compared).toBeGreaterThan(600);
    expect(seen.locks).toBeGreaterThan(50);
    expect(seen.shut).toBeGreaterThan(50);
  }, 600_000);

  it('come to the same in one piece, in chapters, and with the numbers in the states', () => {
    for (let seed = 510_001; seed <= 510_600; seed += 1) {
      const raw = randomStoryWithNumbers(seed, seed % 2 === 0);
      const story = parseStory(withLaterAdditions(raw, seed));
      const result = verdict(explore(story, 1_000_000, new Set()));

      for (const options of [{ inOnePiece: true }, { apart: false }]) {
        expect(
          verdict(explore(story, 1_000_000, new Set(), options)),
          `seed ${seed} ${JSON.stringify(options)}`,
        ).toEqual(result);
      }
    }
  }, 600_000);
});

describe('the numbers and the words in the texts, in the checker', () => {
  const stats = { money: { nameKey: 'stat.money', initial: 5 } };
  const spend = { effects: [{ type: 'changeStat', stat: 'money', by: -1 }] };
  const texts = (more: Json = {}) => ({
    it: {
      'story.title': 'Titolo',
      'section.text': 'Ti restano {stat:money} lire.',
      'choice.end': 'Paga {stat:money}',
      'choice.spend': 'Spendi',
      'stat.money': 'Soldi',
      'ending.victory': 'Fine',
      ...more,
    },
  });
  const shop = (overrides: Json = {}) =>
    rawStory(
      { start: choices([choice('spend', 'start', spend), choice('end', 'won')]), ...won },
      {
        ...bare,
        calendar: undefined,
        endings: { victory: { titleKey: 'ending.victory' } },
        stats,
        ...overrides,
      },
    );
  const told = (raw: Json, locales: Json) =>
    checkStory({ story: raw, locales }).map(({ code, location, details }) => [
      code,
      location.path,
      details.name ?? details.usedAt ?? '',
    ]);

  it('may be those of any stat of the book', () => {
    expect(told(shop(), texts())).toEqual([]);
  });

  it('are an error when no stat has that name, or when it is not written as it should', () => {
    const wrong = { 'section.text': '{stat:gold} {stat: money} {Stat:money} {stat:money}' };
    expect(told(shop(), texts(wrong))).toEqual([
      ['undeclared-placeholder', 'section.text', 'stat:gold'],
      ['undeclared-placeholder', 'section.text', 'stat: money'],
      ['undeclared-placeholder', 'section.text', 'Stat:money'],
    ]);
  });

  it('are an error where the app shows a text as it is written', () => {
    const where = (more: Json, overrides: Json = {}) =>
      checkStory({ story: shop(overrides), locales: texts(more) }).map(
        ({ code, location, details }) => [code, location.path, details.usedAt],
      );
    expect(where({ 'stat.money': 'Soldi ({stat:money})' })).toEqual([
      ['placeholder-not-filled', 'stat.money', 'stats.money.nameKey'],
    ]);
    expect(
      where(
        { 'ending.victory': 'La fine di {name}', nobody: 'nessuno' },
        {
          sections: {
            start: {
              type: 'input',
              textKey: 'section.text',
              variable: 'name',
              next: { to: 'hall' },
            },
            hall: choices([choice('spend', 'hall', spend), choice('end', 'won')]),
            ...won,
          },
          variables: { name: { fallbackKey: 'nobody' } },
        },
      ),
    ).toEqual([['placeholder-not-filled', 'ending.victory', 'endings.victory.titleKey']]);
  });

  it('are an error in the words of the app the book says in its own way', () => {
    const used = (more: Json) =>
      checkStory({
        story: shop({ variables: { name: {} } }),
        locales: texts(more),
      }).flatMap(({ code, location, details }) =>
        code.includes('placeholder') ? [[code, location.path, details.name, details.usedAt]] : [],
      );

    expect(used({ 'ui.chapter.end': 'Riposa, {name}: devi {stat:money} lire.' })).toEqual([
      ['placeholder-not-filled', 'ui.chapter.end', 'name', 'ui.chapter.end'],
      ['placeholder-not-filled', 'ui.chapter.end', 'stat:money', 'ui.chapter.end'],
    ]);
    // A gap those words do have is filled with what has changed, not with an answer.
    expect(used({ 'ui.changes.gained': 'Ora hai {name}, e {stat:money} lire.' })).toEqual([
      ['placeholder-not-filled', 'ui.changes.gained', 'stat:money', 'ui.changes.gained'],
    ]);
  });

  it('are a use of the stat, even of one that never changes', () => {
    const fixed = shop({
      sections: { start: choices([choice('end', 'won')]), ...won },
    });
    const without = { 'choice.spend': undefined };
    const given = (more: Json) =>
      JSON.parse(JSON.stringify(texts({ ...without, ...more }))) as Json;

    expect(told(fixed, given({}))).toEqual([]);
    expect(told(fixed, given({ 'section.text': 'Ciao.', 'choice.end': 'Via' }))).toEqual([
      ['unused-declaration', 'stats.money', 'money'],
    ]);
  });

  it('ask for the texts of the names of the days and of who gives no name', () => {
    const raw = shop({
      calendar: { ...calendar, dayNames: ['day.one', 'day.two'] },
      variables: { name: { fallbackKey: 'nobody' } },
    });
    const missing = checkStory({ story: raw, locales: texts() }).flatMap(
      ({ code, location, details }) =>
        code === 'missing-text-key' ? [[location.path, details.usedAt]] : [],
    );

    expect(missing).toEqual(
      expect.arrayContaining([
        ['day.one', 'calendar.dayNames.0'],
        ['day.two', 'calendar.dayNames.1'],
        ['nobody', 'variables.name.fallbackKey'],
      ]),
    );
  });

  it('ask for the numbers a chapter has left behind, also in its title', () => {
    const raw = (carries: Json) => ({
      ...rawStory(
        {
          start: choices([choice('spend', 'start', spend), choice('on', 'dawn')], {
            chapter: 'one',
            textKey: 'plain',
          }),
          dawn: choices([choice('end', 'won')], { chapter: 'two', textKey: 'plain' }),
          won: ending('victory', { chapter: 'two', textKey: 'plain' }),
        },
        { ...bare, calendar: undefined, stats },
      ),
      chapters: [
        { id: 'one', titleKey: 'plain', start: 'start' },
        { id: 'two', titleKey: 'title.two', start: 'dawn', carries },
      ],
    });
    const left = (carries: Json) =>
      checkStory({
        story: raw(carries),
        locales: texts({ 'title.two': 'Con {stat:money} lire', plain: 'Testo' }),
      }).flatMap(({ code, location, details }) =>
        code === 'not-carried' ? [[location.path, details.kind, details.name]] : [],
      );

    expect(left({})).toEqual([
      ['chapters.1.titleKey', 'stat', 'money'],
      ['sections.dawn.choices.0.textKey', 'stat', 'money'],
    ]);
    expect(left({ stats: ['money'] })).toEqual([]);
  });
});
