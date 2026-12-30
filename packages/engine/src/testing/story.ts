/** Builders for the small stories used by the tests. */

export function rawStory(
  sections: Record<string, unknown>,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    formatVersion: 1,
    id: 'sample',
    baseLanguage: 'it',
    titleKey: 'story.title',
    start: 'start',
    stats: {
      health: { nameKey: 'stat.health', initial: 10, max: 10 },
      skill: { nameKey: 'stat.skill', initial: 7 },
      money: { nameKey: 'stat.money', initial: 5 },
    },
    items: { lamp: { nameKey: 'item.lamp' }, potion: { nameKey: 'item.potion' } },
    keywords: ['warned'],
    endings: { victory: { titleKey: 'ending.victory' }, defeat: { titleKey: 'ending.defeat' } },
    secrets: { map: { titleKey: 'secret.map' } },
    sections,
    ...overrides,
  };
}

export function choice(id: string, to: string, extra: Record<string, unknown> = {}) {
  return { id, textKey: `choice.${id}`, to, ...extra };
}

export function choices(list: unknown[], extra: Record<string, unknown> = {}) {
  return { type: 'choices', textKey: 'section.text', choices: list, ...extra };
}

export function ending(id: string, extra: Record<string, unknown> = {}) {
  return { type: 'ending', textKey: 'section.text', ending: id, ...extra };
}

export const d6 = (count: number) => ({ count, sides: 6 });

export const combatRules = {
  attackStat: 'skill',
  healthStat: 'health',
  dice: d6(2),
  damageToEnemy: 2,
  damageToPlayer: 2,
};

export const calendar = {
  slots: [
    { id: 'morning', nameKey: 'slot.morning' },
    { id: 'afternoon', nameKey: 'slot.afternoon' },
    { id: 'evening', nameKey: 'slot.evening' },
  ],
};
