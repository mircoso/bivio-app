/**
 * What of a game can still matter from a section on: the stats, items, keywords and visited sections
 * that a rule asks about, there or anywhere that can be reached from there, and whether the time is
 * asked about. The rest may be forgotten, since no action or outcome ahead depends on it.
 *
 * Into a chapter only what it carries crosses: nothing else can matter there of the ones before.
 *
 * What a game has discovered is not part of this: the next game starts with it.
 */
import { carriedIn, chaptersOf, remembers, type Chapters } from '../chapters';
import type { Chapter, Condition, Section, Story } from '../schema';
import { timeTriggersOf } from '../time';
import type { TextCondition } from './abstraction';
import { exitsOf, rulesOf } from './walk';

export interface Live {
  stats: Set<string>;
  items: Set<string>;
  keywords: Set<string>;
  visited: Set<string>;
  time: boolean;
}

const nothing = (): Live => ({
  stats: new Set(),
  items: new Set(),
  keywords: new Set(),
  visited: new Set(),
  time: false,
});

/** Of what can matter in a chapter, what is brought there from before it. */
function brought(live: Live, { carries }: Chapter): Live {
  const among = (names: Iterable<string>, live: ReadonlySet<string>) =>
    new Set([...names].filter((name) => live.has(name)));
  return {
    stats: among(carriedIn(carries.stats).keys(), live.stats),
    items: among(carriedIn(carries.items).keys(), live.items),
    keywords: among(carries.keywords, live.keywords),
    visited: among(carries.visited, live.visited),
    time: carries.calendar && live.time,
  };
}

/** Adds to `into` all of `from`, and says whether that was anything new. */
function join(into: Live, from: Live): boolean {
  let grown = false;
  for (const kind of ['stats', 'items', 'keywords', 'visited'] as const) {
    for (const name of from[kind]) {
      if (!into[kind].has(name)) {
        into[kind].add(name);
        grown = true;
      }
    }
  }
  if (from.time && !into.time) {
    into.time = true;
    grown = true;
  }
  return grown;
}

function ask(story: Story, live: Live, name: string, condition: Condition): void {
  switch (condition.type) {
    case 'all':
    case 'any':
      condition.of.forEach((inner) => ask(story, live, name, inner));
      return;
    case 'not':
      ask(story, live, name, condition.condition);
      return;
    case 'stat':
      live.stats.add(condition.stat);
      return;
    case 'item':
      live.items.add(condition.item);
      return;
    case 'keyword':
      live.keywords.add(condition.keyword);
      return;
    case 'visited':
      // About a section of another chapter, unless it is carried, the answer is always no.
      if (remembers(story, condition.section, name)) {
        live.visited.add(condition.section);
      }
      return;
    case 'firstVisit':
      // Asked about the section itself: whether it has been visited matters wherever it can be
      // reached from. What earlier games visited is all kept, so `firstVisitEver` adds nothing.
      live.visited.add(name);
      return;
    case 'day':
    case 'timeSlot':
      live.time = true;
      return;
  }
}

/**
 * What the rules read while the reader is in a section. A threshold may hold wherever it works, so
 * the stats that have one, or the time, are read all over there.
 */
function readIn(story: Story, chapters: Chapters, name: string, section: Section): Live {
  const live = nothing();
  const works = ({ to }: { to: string }) => chapters.works(to, name);
  live.time = timeTriggersOf(story).some(works);
  for (const [stat, { triggers }] of Object.entries(story.stats)) {
    if (triggers.some(works)) {
      live.stats.add(stat);
    }
  }
  for (const { condition } of rulesOf(name, section)) {
    ask(story, live, name, condition);
  }
  if (section.type === 'check' && section.check.stat !== undefined) {
    live.stats.add(section.check.stat);
  } else if (section.type === 'combat' && story.combat) {
    live.stats.add(story.combat.attackStat).add(story.combat.healthStat);
  }
  return live;
}

/** What can matter from each section on, to the rules and to the given conditions of texts. */
export function liveness(
  story: Story,
  texts: readonly TextCondition[] = [],
): ReadonlyMap<string, Live> {
  const chapters = chaptersOf(story);
  const sections = Object.entries(story.sections);
  const live = new Map(
    sections.map(([name, section]) => [name, readIn(story, chapters, name, section)]),
  );
  for (const { section, condition } of texts) {
    ask(story, live.get(section) as Live, section, condition);
  }
  // A threshold may take the reader to its target from anywhere it works.
  const redirects = [
    ...Object.values(story.stats).flatMap(({ triggers }) => triggers),
    ...timeTriggersOf(story),
  ].map((trigger) => trigger.to);
  const next = new Map(
    sections.map(([name, section]) => [
      name,
      [
        ...new Set([
          ...exitsOf(name, section).map((exit) => exit.to),
          ...redirects.filter((target) => chapters.works(target, name)),
        ]),
      ],
    ]),
  );

  let grown = true;
  while (grown) {
    grown = false;
    // Sections are mostly written in the order they are reached: backwards, few passes are needed.
    for (let i = sections.length - 1; i >= 0; i -= 1) {
      const name = sections[i]?.[0] as string;
      const here = live.get(name) as Live;
      for (const target of next.get(name) ?? []) {
        const there = live.get(target);
        const begun = chapters.begun(name, target);
        if (there && join(here, begun ? brought(there, begun) : there)) {
          grown = true;
        }
      }
    }
  }
  return live;
}
