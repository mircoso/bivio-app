/** Plays the demo book shipped in `stories/`, from its files, with the real engine. */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkStory } from '../src/check';
import {
  createEngine,
  fillPlaceholders,
  parseLocale,
  parseStory,
  type Action,
  type Check,
  type Condition,
  type Effect,
  type GameMemory,
  type GameState,
  type Section,
} from '../src/index';

const folder = fileURLToPath(new URL('../../../stories/glasshouse-night/', import.meta.url));
const read = (file: string): unknown => JSON.parse(readFileSync(folder + file, 'utf8'));

const document = read('story.json');
const documents = Object.fromEntries(
  readdirSync(folder + 'locales').map((file) => [
    file.replace('.json', ''),
    read(`locales/${file}`),
  ]),
);
const story = parseStory(document);
const engine = createEngine(story);
const locales = Object.entries(documents).map(
  ([language, texts]) => [language, parseLocale(texts)] as const,
);

/** A recorded run: the seed and what the reader does, `choose` actions by their id alone. */
interface Run {
  seed: number;
  steps: string;
  /** The section where the run stops. */
  stopsAt: string;
}

const RUNS = {
  flowering: {
    seed: 5,
    steps:
      'answer:Ada read go ferns scarf vent roll down shed oil matches back boiler oil ' +
      'attack attack attack next logbook match up watch',
    stopsAt: 'bloom',
  },
  greenLeaves: { seed: 1, steps: 'answer:Ada go shed blanket back wrap wait', stopsAt: 'leaves' },
  hoarfrost: {
    seed: 1,
    steps: 'answer:Ada go shed stove stove stove back daybreak wait',
    stopsAt: 'frost',
  },
  // Needs the memory of a finished game: the pot is not there the first time.
  seed: { seed: 1, steps: 'answer:Ada pot go trapdoor tap plant', stopsAt: 'heir' },
  // The logbook unread: a wrong valve, then a pilot flame that fails once.
  steamAndPilot: {
    seed: 19,
    steps:
      'answer:Ada go boiler force attack attack attack next red retry blue ' +
      'lantern roll lantern roll up stay',
    stopsAt: 'leaves',
  },
  beatenByTheWheel: {
    seed: 1,
    steps:
      'answer:Ada go seedlings move boiler force flee force ' +
      'attack attack attack attack attack back shed stove',
    stopsAt: 'shed',
  },
  // Needs the memory of a finished game, like the run to the seed, which it leaves in its tin.
  secretKept: {
    seed: 1,
    steps: 'answer:Ada pot go trapdoor tap back shed blanket back wrap wait',
    stopsAt: 'leaves',
  },
  // Three falls from the ladder: the warmth threshold sends the reader to the shed.
  overcomeByTheCold: {
    seed: 39,
    steps: 'answer:Ada go vent roll retry roll retry roll continue up',
    stopsAt: 'shed',
  },
} satisfies Record<string, Run>;

function actionOf(step: string): Action {
  if (step === 'roll' || step === 'attack' || step === 'flee' || step === 'continue') {
    return { type: step };
  }
  return step.startsWith('answer:')
    ? { type: 'answer', value: step.slice('answer:'.length) }
    : { type: 'choose', choice: step };
}

/** Every state of a run, the first one included. */
function play({ seed, steps }: Run, memory?: GameMemory): GameState[] {
  const states = [engine.start({ seed, ...(memory && { memory }) })];
  for (const step of steps.split(' ').filter(Boolean)) {
    states.push(engine.reduce(states.at(-1) as GameState, actionOf(step)));
  }
  return states;
}

const last = (states: GameState[]) => states.at(-1) as GameState;

const SECOND_GAMES = new Set(['seed', 'secretKept']);

/** Every run; the ones that need a second game start with the memory of a finished one. */
function playAll(): [string, GameState[]][] {
  return Object.entries(RUNS).map(([name, run]) => [
    name,
    play(run, SECOND_GAMES.has(name) ? last(play(RUNS.flowering)).memory : undefined),
  ]);
}

const offered = (state: GameState) => engine.choices(state).map((choice) => choice.id);

describe('the demo book', () => {
  // The whole book is played through, state by state: many seconds, and a minute on a small machine.
  it('passes story-check without a warning', { timeout: 240_000 }, () => {
    expect(checkStory({ story: document, locales: documents })).toEqual([]);
  });

  it('is in Italian and English, with the same text keys', () => {
    const keys = (language: string) => Object.keys(documents[language] as object).sort();

    expect(Object.keys(documents).sort()).toEqual(['en', 'it']);
    expect(keys('en')).toEqual(keys('it'));
    expect(story.baseLanguage).toBe('it');
  });

  it.each([
    ['flowering', 'flowering'],
    ['greenLeaves', 'leaves'],
    ['hoarfrost', 'hoarfrost'],
  ] as const)('can be finished: %s', (name, ending) => {
    const end = last(play(RUNS[name]));

    expect(end).toMatchObject({ status: 'ended', sectionId: RUNS[name].stopsAt });
    expect(end.memory.endings).toEqual([ending]);
  });

  it('opens the way to the seed only from the second game', () => {
    const firstOffice = play({ ...RUNS.flowering, steps: 'answer:Ada' });
    expect(offered(last(firstOffice))).not.toContain('pot');

    const first = last(play(RUNS.flowering));
    const second = play(RUNS.seed, first.memory);

    expect(offered(second[1] as GameState)).toContain('pot');
    expect(last(second)).toMatchObject({ status: 'ended', sectionId: 'heir' });
    expect(last(second).memory).toMatchObject({
      endings: ['flowering', 'seed'],
      secrets: ['letter'],
    });
  });

  it('cannot be asked for the way to the seed in a first game', () => {
    expect(() => play(RUNS.seed)).toThrow('not available');
  });

  it('has a recorded run through every section, reaching every ending', () => {
    const runs = playAll();
    const visited = new Set(runs.flatMap(([, states]) => last(states).visited));
    const endings = new Set(runs.flatMap(([, states]) => last(states).memory.endings));

    expect(runs.map(([name, states]) => [name, last(states).sectionId])).toEqual(
      Object.entries(RUNS).map(([name, run]) => [name, run.stopsAt]),
    );
    expect([...visited].sort()).toEqual(Object.keys(story.sections).sort());
    expect([...endings].sort()).toEqual(Object.keys(story.endings).sort());
  });

  it('shows complete texts in both languages all along those runs', () => {
    const shown = playAll().flatMap(([, states]) =>
      states.flatMap((state) => {
        const choices = engine
          .choices(state)
          .flatMap((view) => [view.textKey, ...(view.available ? [] : [view.lockedTextKey])]);
        return locales.flatMap(([language, texts]) =>
          [...engine.text(state), ...choices].map((key) => ({
            language,
            key,
            text: fillPlaceholders(texts[key as string] ?? '', state.variables),
          })),
        );
      }),
    );

    expect(shown.length).toBeGreaterThan(100);
    expect(shown.filter(({ text }) => text === '' || /[{}]/.test(text))).toEqual([]);
  });

  it('uses every kind of section, condition, effect and check of the story format', () => {
    // A kind added to the format makes these lists, and so the type check, incomplete.
    const sections: Record<Section['type'], true> = {
      choices: true,
      check: true,
      combat: true,
      input: true,
      ending: true,
    };
    // The demo book predates the conditions on a first visit, which have tests of their own.
    const conditions: Record<Exclude<Condition['type'], 'firstVisit' | 'firstVisitEver'>, true> = {
      all: true,
      any: true,
      not: true,
      stat: true,
      item: true,
      keyword: true,
      visited: true,
      endingReached: true,
      endingsReached: true,
      lastEnding: true,
      secretDiscovered: true,
      day: true,
      timeSlot: true,
    };
    // Nor does it go on to a given moment, which has tests of its own too.
    const effects: Record<Exclude<Effect['type'], 'advanceTo'>, true> = {
      changeStat: true,
      setStat: true,
      addItem: true,
      removeItem: true,
      addKeyword: true,
      removeKeyword: true,
      discoverSecret: true,
      advanceTime: true,
    };
    const rules: Record<Check['rule'], true> = { 'roll-under': true, 'roll-over': true };

    const used = { section: new Set<string>(), condition: new Set<string>() };
    const effectsUsed = new Set<string>();
    const rulesUsed = new Set<string>();
    const modifiers: number[] = [];
    const noteCondition = (condition: Condition) => {
      used.condition.add(condition.type);
      if (condition.type === 'all' || condition.type === 'any') {
        condition.of.forEach(noteCondition);
      } else if (condition.type === 'not') {
        noteCondition(condition.condition);
      }
    };
    const noteEffects = (list: Effect[]) => list.forEach((effect) => effectsUsed.add(effect.type));

    for (const section of Object.values(story.sections)) {
      used.section.add(section.type);
      noteEffects(section.onEnter);
      section.body?.forEach((fragment) => fragment.when && noteCondition(fragment.when));
      if (section.type === 'choices') {
        for (const choice of section.choices) {
          if (choice.when) {
            noteCondition(choice.when);
          }
          noteEffects(choice.effects);
        }
      } else if (section.type === 'check') {
        rulesUsed.add(section.check.rule);
        if (section.check.rule === 'roll-under') {
          modifiers.push(section.check.modifier);
        }
        noteEffects(section.success.effects);
        noteEffects(section.failure.effects);
      } else if (section.type === 'combat') {
        noteEffects(section.victory.effects);
        noteEffects(section.defeat.effects);
        noteEffects(section.flee?.effects ?? []);
      } else if (section.type === 'input') {
        noteEffects(section.next.effects);
      }
    }

    expect([...used.section].sort()).toEqual(Object.keys(sections).sort());
    expect([...used.condition].sort()).toEqual(Object.keys(conditions).sort());
    expect([...effectsUsed].sort()).toEqual(Object.keys(effects).sort());
    expect([...rulesUsed].sort()).toEqual(Object.keys(rules).sort());
    expect(modifiers.some((modifier) => modifier !== 0)).toBe(true);
    expect(story.stats.care?.hidden).toBe(true);
    expect(Object.values(story.sections).every((section) => section.mood !== undefined)).toBe(true);
  });

  it('plays those mechanics along the recorded runs', () => {
    const states = playAll().flatMap(([, run]) => run);
    const some = (test: (state: GameState) => boolean) => states.some(test);
    const rolled = (rule: Check['rule'], success: boolean) =>
      some((state) => {
        const roll = state.lastRoll;
        const from = states[states.indexOf(state) - 1];
        const section = from && story.sections[from.sectionId];
        return (
          roll?.kind === 'check' &&
          roll.success === success &&
          section?.type === 'check' &&
          section.check.rule === rule
        );
      });
    const shown = (key: string) => some((state) => engine.text(state).includes(key));

    expect(some((state) => state.pendingSectionId === 'numb')).toBe(true);
    expect(rolled('roll-under', true)).toBe(true);
    expect(rolled('roll-under', false)).toBe(true);
    expect(rolled('roll-over', true)).toBe(true);
    expect(rolled('roll-over', false)).toBe(true);
    expect(some((state) => state.lastRoll?.kind === 'combat-round')).toBe(true);
    expect(some((state) => state.calendar?.slot === 3)).toBe(true);
    expect(some((state) => (state.stats.care ?? 0) >= 2)).toBe(true);
    // What an earlier game or this one has found changes what is read.
    expect(shown('office.photo')).toBe(true);
    expect(shown('leaves.seed')).toBe(true);
    // Warming up at the stove takes the numbness of the wheel away.
    expect(shown('shed.sore')).toBe(true);
    const beaten = play(RUNS.beatenByTheWheel);
    expect(beaten.at(-2)?.keywords).toContain('numb-hands');
    expect(last(beaten).keywords).not.toContain('numb-hands');
  });

  it('does not show in the shed what the reader has already taken', () => {
    const inShed = playAll()
      .flatMap(([, run]) => run)
      .filter((state) => state.sectionId === 'shed');
    const things = ['oil', 'matches', 'blanket'];

    expect(things.map((thing) => inShed.some((state) => !offered(state).includes(thing)))).toEqual([
      true,
      true,
      true,
    ]);
    for (const state of inShed) {
      expect(things.filter((thing) => engine.text(state).includes(`shed.${thing}`))).toEqual(
        things.filter((thing) => offered(state).includes(thing)),
      );
    }
  });
});

describe('the pictures of the demo book', () => {
  const pictures = [story.cover, ...Object.values(story.sections).map(({ image }) => image)];
  const files = [...new Set(pictures.flatMap((picture) => (picture ? [picture.src] : [])))];
  const source = (file: string) => readFileSync(folder + file, 'utf8');
  /** Width over height of the drawing, from its view box. */
  const shape = (file: string) => {
    const [, width, height] = /viewBox="0 0 (\d+) (\d+)"/.exec(source(file)) ?? [];
    return Number(width) / Number(height);
  };

  it('are a cover at 2:3 and four or five scenes at 16:9', () => {
    const cover = story.cover?.src ?? '';
    const scenes = files.filter((file) => file !== cover);

    expect(shape(cover)).toBeCloseTo(2 / 3);
    expect(scenes.length).toBeGreaterThanOrEqual(4);
    expect(scenes.length).toBeLessThanOrEqual(5);
    scenes.forEach((file) => expect(shape(file), file).toBeCloseTo(16 / 9));
  });

  it('are light vector drawings that need nothing else: no raster, font or script', () => {
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(file.endsWith('.svg'), file).toBe(true);
      expect(Buffer.byteLength(source(file)), file).toBeLessThan(40 * 1024);
      expect(source(file), file).not.toMatch(/<(image|text|script|foreignObject)\b|data:|@font/);
      expect(source(file), file).not.toMatch(/href="(?!#)|url\((?!#)/);
    }
  });

  it('are described in every language', () => {
    expect(files.length).toBeGreaterThan(0);
    for (const picture of pictures) {
      if (picture) {
        for (const [language, texts] of locales) {
          expect(texts[picture.altKey], `${language} ${picture.altKey}`).toBeTruthy();
        }
      }
    }
  });
});
