/**
 * What the reader may be told about the last action: the dice and what changed. Hidden abilities
 * and unnamed keywords never appear, not even through a total that would give them away.
 */
import type { GameState, Story } from '@bivio/engine';

export type Change =
  | { kind: 'item'; nameKey: string; by: number }
  | { kind: 'stat'; nameKey: string; from: number; to: number }
  | { kind: 'note'; textKey: string; added: boolean }
  | { kind: 'time'; day: number; slotKey: string }
  | { kind: 'secret'; titleKey: string }
  /** The reader is where they were, and nothing that can be seen changed. */
  | { kind: 'stayed' };

export type RollReport =
  | {
      kind: 'check';
      rule: 'roll-under' | 'roll-over';
      dice: number[];
      modifier?: number;
      bonus?: { nameKey: string; value: number };
      total?: number;
      target?: number;
      success: boolean;
    }
  | {
      kind: 'combat';
      heroDice: number[];
      heroTotal?: number;
      enemyKey: string;
      /** What the enemy has left, while the fight goes on. */
      enemyHealth?: number;
      enemyMaxHealth: number;
      enemyDice: number[];
      enemyTotal: number;
      damaged: 'hero' | 'enemy' | null;
    };

const isHidden = (story: Story, stat: string) => story.stats[stat]?.hidden !== false;

function rollOf(story: Story, before: GameState, after: GameState): RollReport | null {
  const roll = after.lastRoll;
  const section = story.sections[before.sectionId];
  if (roll?.kind === 'check' && section?.type === 'check') {
    const { check } = section;
    const base = { kind: 'check' as const, rule: check.rule, dice: roll.dice };
    const { total, target, success } = roll;
    if (check.rule === 'roll-under') {
      // The target is the ability itself.
      return {
        ...base,
        ...(check.modifier !== 0 && { modifier: check.modifier }),
        total,
        ...(!isHidden(story, check.stat) && { target }),
        success,
      };
    }
    const bonusName = check.stat ?? '';
    const stat = story.stats[bonusName];
    // With a hidden bonus the total would tell how much it is.
    if (stat?.hidden) {
      return { ...base, success };
    }
    return {
      ...base,
      ...(stat && { bonus: { nameKey: stat.nameKey, value: before.stats[bonusName] ?? 0 } }),
      total,
      target,
      success,
    };
  }
  if (roll?.kind === 'combat-round' && section?.type === 'combat' && story.combat) {
    const { heroDice, heroTotal, enemyDice, enemyTotal, damaged } = roll;
    return {
      kind: 'combat',
      heroDice,
      ...(!isHidden(story, story.combat.attackStat) && { heroTotal }),
      enemyKey: section.enemy.nameKey,
      ...(after.enemyHealth !== null && { enemyHealth: after.enemyHealth }),
      enemyMaxHealth: section.enemy.health,
      enemyDice,
      enemyTotal,
      damaged,
    };
  }
  return null;
}

function changesBetween(story: Story, before: GameState, after: GameState): Change[] {
  const changes: Change[] = [];
  for (const [name, { nameKey }] of Object.entries(story.items)) {
    const by = (after.inventory[name] ?? 0) - (before.inventory[name] ?? 0);
    if (by !== 0) {
      changes.push({ kind: 'item', nameKey, by });
    }
  }
  for (const [name, { nameKey, hidden }] of Object.entries(story.stats)) {
    const from = before.stats[name] ?? 0;
    const to = after.stats[name] ?? 0;
    if (!hidden && from !== to) {
      changes.push({ kind: 'stat', nameKey, from, to });
    }
  }
  for (const [name, textKey] of Object.entries(story.keywordNames)) {
    const added = after.keywords.includes(name);
    if (added !== before.keywords.includes(name)) {
      changes.push({ kind: 'note', textKey, added });
    }
  }
  const { calendar } = after;
  const slot = calendar && story.calendar?.slots[calendar.slot];
  if (slot && (calendar.day !== before.calendar?.day || calendar.slot !== before.calendar.slot)) {
    changes.push({ kind: 'time', day: calendar.day, slotKey: slot.nameKey });
  }
  for (const [name, { titleKey }] of Object.entries(story.secrets)) {
    if (after.memory.secrets.includes(name) && !before.memory.secrets.includes(name)) {
      changes.push({ kind: 'secret', titleKey });
    }
  }
  return changes;
}

export function describeStep(story: Story, before: GameState, after: GameState) {
  const roll = rollOf(story, before, after);
  const changes = changesBetween(story, before, after);
  if (changes.length === 0 && !roll && after.sectionId === before.sectionId) {
    changes.push({ kind: 'stayed' });
  }
  return { roll, changes };
}
