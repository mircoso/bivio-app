import { describe, expect, it } from 'vitest';
import { StoryFormatError } from './errors';
import { parseLocale, parseStory } from './parse';
import { calendar, choice, choices, combatRules, d6, ending, rawStory } from './testing/story';

const basic = () => ({ start: choices([choice('go', 'end')]), end: ending('victory') });

function failure(data: unknown): StoryFormatError {
  try {
    parseStory(data);
  } catch (error) {
    if (error instanceof StoryFormatError) {
      return error;
    }
    throw error;
  }
  throw new Error('The story was accepted');
}

const issuePaths = (data: unknown) => failure(data).issues.map((issue) => issue.path);

describe('parseStory', () => {
  it('accepts a story and fills in the defaults', () => {
    const story = parseStory(rawStory(basic()));

    expect(story.stats.skill).toMatchObject({ initial: 7, min: 0 });
    expect(story.sections.start).toMatchObject({
      type: 'choices',
      onEnter: [],
      choices: [{ id: 'go', to: 'end', effects: [], ifLocked: 'show' }],
    });
  });

  it('accepts a book that declares no stats, items, keywords or secrets', () => {
    const story = parseStory({
      formatVersion: 1,
      id: 'plain',
      baseLanguage: 'en',
      titleKey: 'story.title',
      start: 'start',
      endings: { victory: { titleKey: 'ending.victory' } },
      sections: basic(),
    });

    expect(story).toMatchObject({ stats: {}, items: {}, keywords: [], secrets: {} });
  });

  it.each(['en-12', 'pt_BR', 'English'])('rejects "%s" as the base language', (baseLanguage) => {
    expect(failure(rawStory(basic(), { baseLanguage })).code).toBe('invalid-story');
  });

  it('rejects a format version it does not know', () => {
    const error = failure(rawStory(basic(), { formatVersion: 2 }));

    expect(error.code).toBe('unsupported-format-version');
  });

  it.each([
    ['no format version', { id: 'sample' }],
    ['not an object', 'story'],
    ['nothing', null],
  ])('rejects %s as an invalid story', (_label, data) => {
    expect(failure(data).code).toBe('invalid-story');
  });

  it('reports a misspelled property instead of ignoring it', () => {
    const sections = {
      start: choices([choice('go', 'end', { efects: [] })]),
      end: ending('victory'),
    };

    expect(issuePaths(rawStory(sections))).toEqual(['sections.start.choices.0']);
  });

  it.each([
    ['above its maximum', { nameKey: 'n', initial: 11, max: 10 }],
    ['below its minimum', { nameKey: 'n', initial: 1, min: 2 }],
    ['with a maximum below the minimum', { nameKey: 'n', initial: 5, min: 5, max: 4 }],
    ['that is not an integer', { nameKey: 'n', initial: 1.5 }],
  ])('rejects a stat %s', (_label, stat) => {
    expect(failure(rawStory(basic(), { stats: { luck: stat } })).code).toBe('invalid-story');
  });

  it('rejects an identifier that is not a plain lowercase name', () => {
    expect(failure(rawStory({ ...basic(), 'Big Hall': ending('victory') })).code).toBe(
      'invalid-story',
    );
  });

  it.each([
    ['the start section', { start: 'nowhere' }, 'start'],
    [
      'the section of a stat threshold',
      { stats: { health: { nameKey: 'n', initial: 1, triggers: [{ atMost: 0, to: 'nowhere' }] } } },
      'stats.health.triggers.0.to',
    ],
    ['a combat stat', { combat: { ...combatRules, attackStat: 'luck' } }, 'combat.attackStat'],
  ])('rejects a missing reference in %s', (_label, overrides, path) => {
    expect(issuePaths(rawStory(basic(), overrides))).toContain(path);
  });

  it.each([
    ['choice target', { to: 'nowhere' }, 'to'],
    ['stat condition', { when: { type: 'stat', stat: 'luck', atLeast: 1 } }, 'when.stat'],
    ['item condition', { when: { type: 'item', item: 'rope' } }, 'when.item'],
    ['keyword condition', { when: { type: 'keyword', keyword: 'brave' } }, 'when.keyword'],
    ['visited condition', { when: { type: 'visited', section: 'nowhere' } }, 'when.section'],
    ['ending condition', { when: { type: 'endingReached', ending: 'flight' } }, 'when.ending'],
    [
      'nested condition',
      {
        when: {
          type: 'any',
          of: [{ type: 'not', condition: { type: 'secretDiscovered', secret: 'door' } }],
        },
      },
      'when.of.0.condition.secret',
    ],
    ['stat effect', { effects: [{ type: 'changeStat', stat: 'luck', by: 1 }] }, 'effects.0.stat'],
    ['item effect', { effects: [{ type: 'addItem', item: 'rope' }] }, 'effects.0.item'],
    [
      'keyword effect',
      { effects: [{ type: 'addKeyword', keyword: 'brave' }] },
      'effects.0.keyword',
    ],
    [
      'secret effect',
      { effects: [{ type: 'discoverSecret', secret: 'door' }] },
      'effects.0.secret',
    ],
  ])('rejects an undeclared reference in a %s', (_label, extra, path) => {
    const sections = { start: choices([choice('go', 'end', extra)]), end: ending('victory') };

    expect(issuePaths(rawStory(sections))).toEqual([`sections.start.choices.0.${path}`]);
  });

  it('rejects undeclared references in section effects, endings, checks and combats', () => {
    const sections = {
      start: choices([choice('go', 'end')], {
        onEnter: [{ type: 'setStat', stat: 'luck', value: 1 }],
      }),
      end: ending('flight'),
      trial: {
        type: 'check',
        textKey: 't',
        check: { rule: 'roll-under', dice: d6(2), stat: 'luck' },
        success: { to: 'nowhere' },
        failure: { to: 'end' },
      },
      fight: {
        type: 'combat',
        textKey: 't',
        enemy: { nameKey: 'n', attack: 5, health: 4 },
        victory: { to: 'end' },
        defeat: { to: 'end', effects: [{ type: 'addItem', item: 'rope' }] },
        flee: { to: 'nowhere' },
      },
    };

    expect(issuePaths(rawStory(sections, { combat: combatRules }))).toEqual([
      'sections.start.onEnter.0.stat',
      'sections.end.ending',
      'sections.trial.check.stat',
      'sections.trial.success.to',
      'sections.fight.defeat.effects.0.item',
      'sections.fight.flee.to',
    ]);
  });

  it('rejects a combat in a story without combat rules', () => {
    const sections = {
      ...basic(),
      fight: {
        type: 'combat',
        textKey: 't',
        enemy: { nameKey: 'n', attack: 5, health: 4 },
        victory: { to: 'end' },
        defeat: { to: 'end' },
      },
    };

    expect(issuePaths(rawStory(sections))).toEqual(['sections.fight']);
  });

  it('accepts calendar conditions and effects when a calendar is declared', () => {
    const sections = {
      start: choices([
        choice('wait', 'end', {
          when: {
            type: 'all',
            of: [
              { type: 'day', atMost: 3 },
              { type: 'timeSlot', slot: 'morning' },
            ],
          },
          effects: [{ type: 'advanceTime' }],
        }),
      ]),
      end: ending('victory'),
    };

    expect(() => parseStory(rawStory(sections, { calendar }))).not.toThrow();
    expect(issuePaths(rawStory(sections))).toEqual([
      'sections.start.choices.0.when.of.0',
      'sections.start.choices.0.when.of.1',
      'sections.start.choices.0.effects.0',
    ]);
  });

  it('rejects an unknown time slot', () => {
    const sections = {
      start: choices([choice('go', 'end', { when: { type: 'timeSlot', slot: 'night' } })]),
      end: ending('victory'),
    };

    expect(issuePaths(rawStory(sections, { calendar }))).toEqual([
      'sections.start.choices.0.when.slot',
    ]);
  });

  it.each([
    [
      'choice ids',
      {
        sections: {
          start: choices([choice('go', 'end'), choice('go', 'end')]),
          end: ending('victory'),
        },
      },
      'sections.start.choices.1.id',
    ],
    ['keywords', { keywords: ['warned', 'warned'] }, 'keywords.1'],
    [
      'time slots',
      { calendar: { slots: [calendar.slots[0], calendar.slots[0]] } },
      'calendar.slots.1.id',
    ],
  ])('rejects duplicated %s', (_label, overrides, path) => {
    expect(issuePaths(rawStory(basic(), overrides))).toEqual([path]);
  });

  it.each([
    ['a stat condition without bounds', { when: { type: 'stat', stat: 'skill' } }],
    ['a day condition without bounds', { when: { type: 'day' } }],
  ])('rejects %s', (_label, extra) => {
    const sections = { start: choices([choice('go', 'end', extra)]), end: ending('victory') };

    expect(failure(rawStory(sections, { calendar })).code).toBe('invalid-story');
  });

  it('rejects a section with no choice to make', () => {
    expect(failure(rawStory({ start: choices([]) })).code).toBe('invalid-story');
  });
});

describe('what a book says about itself to readers', () => {
  const sections = { start: ending('victory') };

  it('can describe itself and name the keywords the reader may see', () => {
    const story = parseStory(
      rawStory(sections, {
        descriptionKey: 'story.description',
        keywords: ['warned'],
        keywordNames: { warned: 'note.warned' },
      }),
    );

    expect(story.descriptionKey).toBe('story.description');
    expect(story.keywordNames).toEqual({ warned: 'note.warned' });
  });

  it('needs neither: no keyword is shown unless named', () => {
    const story = parseStory(rawStory(sections));

    expect(story.descriptionKey).toBeUndefined();
    expect(story.keywordNames).toEqual({});
  });

  it('cannot name a keyword it does not declare', () => {
    const story = rawStory(sections, { keywordNames: { warned: 'note.warned' }, keywords: [] });

    expect(() => parseStory(story)).toThrow('Unknown keyword "warned"');
  });
});

describe('parseLocale', () => {
  it('accepts a flat map from text keys to texts', () => {
    expect(parseLocale({ 'story.title': 'Titolo' })).toEqual({ 'story.title': 'Titolo' });
  });

  it.each([
    ['nested objects', { story: { title: 'Titolo' } }],
    ['values that are not text', { 'story.title': 3 }],
    ['not an object', ['Titolo']],
  ])('rejects %s', (_label, data) => {
    expect(() => parseLocale(data)).toThrowError(
      expect.objectContaining({ name: 'StoryFormatError', code: 'invalid-locale' }),
    );
  });
});
