/** Where the reader can get to, whatever the conditions say. */
import { within } from '../conditions';
import type { Effect, Section, Story } from '../schema';
import { isDue, timeTriggersOf } from '../time';
import { finding, type CheckFinding } from './findings';
import { exitsOf, movesTime } from './walk';

/** The stats whose value can change while the reader is in a section or leaving it. */
function statsChangedIn(story: Story, name: string, section: Section): Set<string> {
  const effects = [...section.onEnter, ...exitsOf(name, section).flatMap((exit) => exit.effects)];
  const changed = new Set(
    effects.flatMap((effect) =>
      effect.type === 'changeStat' || effect.type === 'setStat' ? [effect.stat] : [],
    ),
  );
  if (section.type === 'combat' && story.combat) {
    changed.add(story.combat.healthStat);
  }
  return changed;
}

/**
 * The sections where time may just have passed, so that a threshold on the calendar may take the
 * reader from them: those where it passes on entering or leaving, and those a way that makes it
 * pass leads to.
 */
function timedSections(story: Story): ReadonlySet<string> {
  const passes = (effects: readonly Effect[]) =>
    effects.some((effect) => effect.type === 'advanceTime');
  return new Set(
    Object.entries(story.sections).flatMap(([name, section]) => [
      ...(passes(section.onEnter) ? [name] : []),
      ...exitsOf(name, section).flatMap((exit) => (passes(exit.effects) ? [name, exit.to] : [])),
    ]),
  );
}

/** The thresholds on the calendar whose moment may come at all, and whether it has at the start. */
export function reachableTimeTriggers(story: Story) {
  const moves = movesTime(story);
  return timeTriggersOf(story)
    .map((trigger, index) => ({
      index,
      to: trigger.to,
      holdsAtStart: isDue(story, { day: 1, slot: 0 }, trigger),
    }))
    .filter((trigger) => moves || trigger.holdsAtStart);
}

export function graphFindings(story: Story): CheckFinding[] {
  const sections = Object.entries(story.sections);
  const exits = new Map(
    sections.map(([name, section]) => [name, exitsOf(name, section).map((exit) => exit.to)]),
  );
  const triggers = Object.entries(story.stats).flatMap(([stat, { initial, triggers }]) =>
    triggers.map((trigger) => ({ stat, to: trigger.to, holdsAtStart: within(initial, trigger) })),
  );

  // A threshold can apply anywhere, so its target needs no other way in.
  const timed = reachableTimeTriggers(story);
  const reachable = new Set<string>();
  const queue = [story.start, ...[...triggers, ...timed].map((trigger) => trigger.to)];
  for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
    if (exits.has(name) && !reachable.has(name)) {
      reachable.add(name);
      queue.push(...(exits.get(name) ?? []));
    }
  }

  const passing = timedSections(story);

  // Towards an ending, a threshold counts only from the sections that can bring its stat there,
  // or from all of them when the stat starts inside its range.
  const ways = new Map(
    sections.map(([name, section]) => {
      const changed = statsChangedIn(story, name, section);
      const redirects = [
        ...triggers.filter((trigger) => changed.has(trigger.stat) || trigger.holdsAtStart),
        ...timed.filter((trigger) => passing.has(name) || trigger.holdsAtStart),
      ];
      return [name, [...(exits.get(name) ?? []), ...redirects.map((trigger) => trigger.to)]];
    }),
  );
  const canEnd = new Set(
    sections.filter(([, section]) => section.type === 'ending').map(([name]) => name),
  );
  for (let size = -1; size !== canEnd.size;) {
    size = canEnd.size;
    for (const [name, targets] of ways) {
      if (targets.some((target) => canEnd.has(target))) {
        canEnd.add(name);
      }
    }
  }

  return sections.flatMap(([name]) => {
    if (!reachable.has(name)) {
      return [finding('unreachable-section', `sections.${name}`)];
    }
    return canEnd.has(name) ? [] : [finding('no-way-to-ending', `sections.${name}`)];
  });
}
