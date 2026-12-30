/** Choices grouped under the headings a story declares. */
import { describe, expect, it } from 'vitest';
import { checkStory } from './check';
import { engineFor } from './testing/engine';
import { choice, choices, ending, rawStory } from './testing/story';

const groups = [
  { id: 'here', titleKey: 'group.here' },
  { id: 'away', titleKey: 'group.away' },
];

const sections = {
  start: choices([
    choice('look', 'start', { group: 'here' }),
    choice('pry', 'start', {
      group: 'here',
      when: { type: 'item', item: 'lamp' },
      ifLocked: 'hide',
    }),
    choice('walk', 'won', {
      group: 'away',
      when: { type: 'item', item: 'lamp' },
      ifLocked: 'hide',
    }),
    choice('wait', 'start'),
  ]),
  won: ending('victory'),
};

const findings = (overrides: Record<string, unknown>, extra: Record<string, unknown> = sections) =>
  checkStory({ story: rawStory(extra, overrides), locales: {} })
    .filter(({ code }) => !['missing-base-locale'].includes(code))
    .map(({ code, location }) => `${code} ${location.path}`);

describe('a choice in a group', () => {
  it('says which, and one that is in none says nothing', () => {
    const engine = engineFor(sections, { groups });

    expect(engine.choices(engine.start({ seed: 1 })).map(({ id, group }) => [id, group])).toEqual([
      ['look', 'here'],
      ['wait', undefined],
    ]);
  });

  it('leaves nothing of the hidden ones, so nothing of a group that has only those', () => {
    const engine = engineFor(sections, { groups });

    const shown = engine.choices(engine.start({ seed: 1 }));

    expect(JSON.stringify(shown)).not.toContain('away');
    expect(JSON.stringify(shown)).not.toContain('pry');
  });

  it('keeps its group while it is locked in sight', () => {
    const engine = engineFor(
      {
        start: choices([
          choice('open', 'won', { group: 'here', when: { type: 'item', item: 'lamp' } }),
          choice('wait', 'start'),
        ]),
        won: ending('victory'),
      },
      { groups },
    );

    expect(engine.choices(engine.start({ seed: 1 }))[0]).toMatchObject({
      available: false,
      group: 'here',
    });
  });

  it('must name a group the story declares', () => {
    expect(() => engineFor(sections, { groups: [groups[0]] })).toThrowError(
      expect.objectContaining({
        issues: [expect.objectContaining({ path: 'sections.start.choices.2.group' })],
      }),
    );
  });

  it('is reported by the checker with a group that is declared twice or never used', () => {
    expect(findings({ groups: [...groups, groups[0]] })).toContain('duplicate-name groups.2.id');
    expect(findings({ groups: [...groups, { id: 'empty', titleKey: 'group.empty' }] })).toContain(
      'unused-declaration groups.empty',
    );
  });

  it('asks for the text of its heading', () => {
    const locales = { it: {} };

    const missing = checkStory({ story: rawStory(sections, { groups }), locales })
      .filter(({ code }) => code === 'missing-text-key')
      .map(({ location }) => location.path);

    expect(missing).toEqual(expect.arrayContaining(['group.here', 'group.away']));
  });
});
