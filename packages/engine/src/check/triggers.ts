/**
 * A stat threshold must be left behind at its target, or it sends the reader back for ever. One on
 * the calendar is served once, but its moment must be able to come.
 */
import { chaptersOf } from '../chapters';
import type { Effect, StatDefinition, Story } from '../schema';
import { timeTriggersOf } from '../time';
import { finding, type CheckFinding } from './findings';
import { reachableTimeTriggers } from './graph';
import { exitsOf } from './walk';

/** The values a stat can have: effects keep it an interval, so its two ends are enough. */
type Range = [low: number, high: number];
type Trigger = StatDefinition['triggers'][number];

function apply(range: Range, effects: Effect[], stat: string, { min, max }: StatDefinition): Range {
  const clamp = (value: number) => Math.max(min, Math.min(value, max ?? value));
  return effects.reduce<Range>(([low, high], effect) => {
    let next: Range = [low, high];
    if (effect.type === 'changeStat' && effect.stat === stat) {
      next = [clamp(low + effect.by), clamp(high + effect.by)];
    } else if (effect.type === 'setStat' && effect.stat === stat) {
      next = [clamp(effect.value), clamp(effect.value)];
    }
    // An effect with a condition may not happen: what was possible without it still is.
    return effect.when ? [Math.min(low, next[0]), Math.max(high, next[1])] : next;
  }, range);
}

const outside = ([low, high]: Range, { atLeast, atMost }: Trigger) =>
  (atLeast !== undefined && high < atLeast) || (atMost !== undefined && low > atMost);

/** A threshold on the calendar never to be reached, or one whose target is a combat. */
function timeTriggerFindings(story: Story): CheckFinding[] {
  const reachable = new Set(reachableTimeTriggers(story).map((trigger) => trigger.index));
  return timeTriggersOf(story).flatMap((trigger, i): CheckFinding[] => {
    const path = `calendar.triggers.${i}`;
    const details = { threshold: trigger.id, target: trigger.to };
    return [
      ...(reachable.has(i) ? [] : [finding('threshold-never-reached', path, details)]),
      ...(story.sections[trigger.to]?.type === 'combat'
        ? [finding('trigger-to-combat', path, details)]
        : []),
    ];
  });
}

function statTriggerFindings(story: Story): CheckFinding[] {
  const chapters = chaptersOf(story);
  return Object.entries(story.stats).flatMap(([name, stat]) =>
    stat.triggers.flatMap((trigger, i): CheckFinding[] => {
      const path = `stats.${name}.triggers.${i}`;
      const details = { stat: name, target: trigger.to };
      const target = story.sections[trigger.to];
      if (!target || target.type === 'ending') {
        return [];
      }
      if (target.type === 'combat') {
        return [finding('trigger-to-combat', path, details)];
      }

      // Every value that fires the threshold.
      const firing: Range = [
        Math.max(stat.min, trigger.atLeast ?? stat.min),
        Math.min(stat.max ?? Infinity, trigger.atMost ?? Infinity),
      ];
      const entered = apply(firing, target.onEnter, name, stat);
      // An empty range, when no value can fire the threshold, is outside it as well.
      if (outside(entered, trigger)) {
        return [];
      }

      // The reader's first action, with what the section it leads to does on entry.
      // Where the threshold does not work there is nothing to restore: one that opens a chapter has no
      // effect anywhere in it.
      const stuck = exitsOf(trigger.to, target).filter((exit) => {
        if (exit.to === trigger.to || !chapters.works(trigger.to, exit.to)) {
          return false;
        }
        const left = apply(entered, exit.effects, name, stat);
        const next = story.sections[exit.to]?.onEnter ?? [];
        return !outside(apply(left, next, name, stat), trigger);
      });
      if (stuck.length === 0) {
        return [];
      }
      const exits = stuck.map((exit) => exit.path).join(', ');
      return [finding('trigger-not-restoring', path, { ...details, exits })];
    }),
  );
}

export function triggerFindings(story: Story): CheckFinding[] {
  return [...statTriggerFindings(story), ...timeTriggerFindings(story)];
}
