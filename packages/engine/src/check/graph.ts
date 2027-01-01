/** Where the reader can get to, whatever the conditions say. */
import { chaptersOf } from '../chapters';
import { within } from '../conditions';
import type { Effect, Story } from '../schema';
import { isDue, momentOf, timeTriggersOf } from '../time';
import { finding, type CheckFinding } from './findings';
import { effectsOf, exitsOf } from './walk';

/** The stats whose value may have just changed in each section: as it is entered, or in a fight. */
function statsChanged(story: Story): ReadonlyMap<string, ReadonlySet<string>> {
  const sections = Object.entries(story.sections);
  const changed = new Map(sections.map(([name]) => [name, new Set<string>()]));
  const note = (name: string, effects: readonly Effect[]) => {
    for (const effect of effects) {
      if (effect.type === 'changeStat' || effect.type === 'setStat') {
        changed.get(name)?.add(effect.stat);
      }
    }
  };
  for (const [name, section] of sections) {
    note(name, section.onEnter);
    exitsOf(name, section).forEach((exit) => note(exit.to, exit.effects));
    if (section.type === 'combat' && story.combat) {
      changed.get(name)?.add(story.combat.healthStat);
    }
  }
  return changed;
}

/**
 * The sections where a threshold may have been waiting: the target of another that was due with it,
 * and the section after one where it holds without taking the reader away, as its own target or the
 * defeat of a fight.
 */
function waitingSections(story: Story): ReadonlySet<string> {
  const after = (name: string) => {
    const section = story.sections[name];
    return section ? exitsOf(name, section).map((exit) => exit.to) : [];
  };
  const targets = [
    ...Object.values(story.stats).flatMap(({ triggers }) => triggers),
    ...timeTriggersOf(story),
  ].map(({ to }) => to);
  const defeats = Object.values(story.sections).flatMap((section) =>
    section.type === 'combat' ? [section.defeat.to] : [],
  );
  return new Set([...targets, ...[...targets, ...defeats].flatMap(after)]);
}

/**
 * The sections where time may just have passed, so that a threshold on the calendar may take the
 * reader from them: those where it passes on entering or leaving, and those a way that makes it
 * pass leads to.
 */
function timedSections(story: Story): ReadonlySet<string> {
  const passes = (effects: readonly Effect[]) =>
    effects.some(({ type }) => type === 'advanceTime' || type === 'advanceTo');
  return new Set(
    Object.entries(story.sections).flatMap(([name, section]) => [
      ...(passes(section.onEnter) ? [name] : []),
      ...exitsOf(name, section).flatMap((exit) => (passes(exit.effects) ? [name, exit.to] : [])),
    ]),
  );
}

/**
 * The thresholds on the calendar whose moment may come at all, and whether it has at the start. Time
 * that only goes on to given moments comes to no later one.
 */
export function reachableTimeTriggers(story: Story) {
  const first = { day: 1, slot: 0 };
  const effects = effectsOf(story);
  const flows = effects.some(({ type }) => type === 'advanceTime');
  const moments = effects.flatMap((effect) =>
    effect.type === 'advanceTo' ? [momentOf(story, effect)] : [],
  );
  return timeTriggersOf(story)
    .map((trigger, index) => ({ trigger, index }))
    .filter(
      ({ trigger }) => flows || [first, ...moments].some((moment) => isDue(story, moment, trigger)),
    )
    .map(({ trigger, index }) => ({
      index,
      to: trigger.to,
      holdsAtStart: isDue(story, first, trigger),
    }));
}

export function graphFindings(story: Story): CheckFinding[] {
  const sections = Object.entries(story.sections);
  const exits = new Map(
    sections.map(([name, section]) => [name, exitsOf(name, section).map((exit) => exit.to)]),
  );
  const triggers = Object.entries(story.stats).flatMap(([stat, { initial, triggers }]) =>
    triggers.map((trigger) => ({ stat, to: trigger.to, holdsAtStart: within(initial, trigger) })),
  );

  // A threshold can apply anywhere it works, so its target needs no other way in.
  const timed = reachableTimeTriggers(story);
  const chapters = chaptersOf(story);
  const redirects = [...triggers, ...timed].map((trigger) => trigger.to);
  const reachable = new Set<string>();
  const queue = [story.start];
  for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
    const here = name;
    if (exits.has(here) && !reachable.has(here)) {
      reachable.add(here);
      queue.push(...(exits.get(here) ?? []));
      queue.push(...redirects.filter((to) => chapters.works(to, here)));
    }
  }

  const passing = timedSections(story);
  const changed = statsChanged(story);
  const waiting = waitingSections(story);

  // Towards an ending, a threshold counts only where its stat may have just changed or where it may
  // have been waiting, or from all sections when the stat starts inside its range. A chapter may
  // begin with one that already holds, brought there by what it carries.
  const ways = new Map(
    sections.map(([name]) => {
      const arrived = chapters.openedBy(name) !== null || waiting.has(name);
      const taken = [
        ...triggers.filter(
          (trigger) => changed.get(name)?.has(trigger.stat) || trigger.holdsAtStart || arrived,
        ),
        ...timed.filter((trigger) => passing.has(name) || trigger.holdsAtStart || arrived),
      ].filter((trigger) => chapters.works(trigger.to, name));
      return [name, [...(exits.get(name) ?? []), ...taken.map((trigger) => trigger.to)]];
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
