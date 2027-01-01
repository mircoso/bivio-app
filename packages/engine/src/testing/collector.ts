import { choice, choices, ending } from './story';

type Json = Record<string, unknown>;

/**
 * A book of one place, where things are picked up in any order and two numbers grow, up to the
 * given most: few states without the numbers, and a great many games that bring them there.
 */
export function collector(things: number, most: number): Json {
  const names = Array.from({ length: things }, (_, i) => `thing-${i}`);
  const has = (keyword: string) => ({ type: 'keyword', keyword });
  const more = (stat: string) => ({ effects: [{ type: 'changeStat', stat, by: 1 }] });
  return {
    formatVersion: 1,
    id: 'collector',
    baseLanguage: 'it',
    titleKey: 't',
    start: 'start',
    stats: {
      coins: { nameKey: 't', initial: 0, max: most },
      debts: { nameKey: 't', initial: 0, max: most },
    },
    keywords: names,
    endings: { victory: { titleKey: 't' } },
    sections: {
      start: choices([
        ...names.map((name) =>
          choice(name, 'start', {
            when: { type: 'not', condition: has(name) },
            effects: [{ type: 'addKeyword', keyword: name }],
          }),
        ),
        choice('earn', 'start', more('coins')),
        choice('owe', 'start', more('debts')),
        choice('leave', 'end'),
        choice('rich', 'end', { when: { type: 'stat', stat: 'coins', atLeast: most } }),
        choice('poor', 'end', { when: { type: 'stat', stat: 'debts', atLeast: most } }),
      ]),
      end: ending('victory'),
    },
  };
}
