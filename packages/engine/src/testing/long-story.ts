/**
 * A long book in little: three chapters, each around a place where things are found in any order, a
 * debt grows or is paid and a friendship deepens. Every chapter has about `2 ** finds * 50` states.
 */
export const CHAPTERS = ['one', 'two', 'three'];

type Json = Record<string, unknown>;

export function longStory(finds: number, inChapters = true): Json {
  const sections: Record<string, Json> = {};
  const keywords: string[] = [];
  CHAPTERS.forEach((id, index) => {
    const next = CHAPTERS[index + 1] ?? 'end';
    const names = Array.from({ length: finds }, (_, i) => `${id}-${i}`);
    keywords.push(...names);
    const change = (name: string, stat: string, by: number, when?: Json) => ({
      id: name,
      textKey: 't',
      to: id,
      effects: [{ type: 'changeStat', stat, by }],
      ...(when && { when, ifLocked: 'hide' }),
    });
    const has = (keyword: string) => ({ type: 'keyword', keyword });
    const choices = [
      ...names.map((keyword) => ({
        id: keyword,
        textKey: 't',
        to: id,
        when: { type: 'not', condition: has(keyword) },
        effects: [{ type: 'addKeyword', keyword }],
      })),
      change('borrow', 'debt', 1),
      change('repay', 'debt', -1, { type: 'stat', stat: 'debt', atLeast: 1 }),
      change('befriend', 'bond', 1),
      { id: 'leave', textKey: 't', to: next },
      { id: 'prize', textKey: 't', to: `${id}-prize`, when: { type: 'all', of: names.map(has) } },
    ];
    const chapter = inChapters && { chapter: id };
    sections[id] = { type: 'choices', textKey: 't', choices, ...chapter };
    sections[`${id}-prize`] = {
      type: 'choices',
      textKey: 't',
      choices: [{ id: 'on', textKey: 't', to: next }],
      ...chapter,
    };
  });
  const last = inChapters && { chapter: 'three' };
  const way = (id: string, to: string, stat: string, atLeast: number) => ({
    id,
    textKey: 't',
    to,
    when: { type: 'stat', stat, atLeast },
  });
  sections.end = {
    type: 'choices',
    textKey: 't',
    choices: [
      way('owing', 'poor', 'debt', 1),
      way('loved', 'happy', 'bond', 4),
      { id: 'alone', textKey: 't', to: 'poor' },
    ],
    ...last,
  };
  sections.poor = { type: 'ending', textKey: 't', ending: 'poor', ...last };
  sections.happy = { type: 'ending', textKey: 't', ending: 'happy', ...last };

  const carries = { stats: ['bond', { stat: 'debt', steps: [1] }] };
  return {
    formatVersion: 1,
    id: 'long',
    baseLanguage: 'en',
    titleKey: 't',
    start: 'one',
    stats: {
      bond: { nameKey: 't', initial: 0, max: 4 },
      debt: { nameKey: 't', initial: 0, max: 9 },
    },
    keywords,
    endings: { poor: { titleKey: 't' }, happy: { titleKey: 't' } },
    ...(inChapters && {
      chapters: CHAPTERS.map((id, i) => ({
        id,
        titleKey: 't',
        start: id,
        ...(i > 0 && { carries }),
      })),
    }),
    sections,
  };
}
