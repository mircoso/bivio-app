/**
 * Plays the book with the engine itself, taking every choice and every outcome of the dice, in a
 * first game and in the games that follow with the memory of earlier ones. It finds what the links
 * alone cannot show: what is never open to the reader, and where no ending can be reached from.
 *
 * Only what the rules can tell apart is kept of each state (see `abstraction` and `numbers`), and
 * the search stops at a number of states, or at the work and the memory that go with it: then only
 * what is certain is reported, along with a warning.
 *
 * A book in chapters is explored one chapter at a time, from the states the chapters before really
 * lead to. That is exact: a chapter is entered through one section and never gone back to, so all
 * that comes after depends on the state it is entered in alone. Only those states are kept from a
 * chapter to the next, and the number of states allowed is for each chapter.
 */
import { chaptersOf } from '../chapters';
import type { Story, TimeTrigger } from '../schema';
import { timeTriggersOf } from '../time';
import type { TextCondition } from './abstraction';
import { multipliers, type Multiplier } from './entries';
import { finding, type CheckFinding } from './findings';
import { reachableTimeTriggers } from './graph';
import { searcher, type SearchOptions, type Span } from './search';

export const DEFAULT_MAX_STATES = 1_000_000;

/** The most states a search can be allowed: the tables that hold them take no more. */
export const MOST_STATES = 8_000_000;

/** What was done to explore a chapter. */
export interface ChapterExploration {
  id: string;
  states: number;
  counted: number;
  /** In how many different states it is entered: for the first, with how many memories. */
  entries: number;
  entriesCounted: number;
  /** There are no more entries than those: otherwise some may have been missed. */
  allEntries: boolean;
  /** Every state was looked at: what is never open or never reached in it is known. */
  seen: boolean;
  /**
   * So was every one of the chapters it leads to, so that its dead ends are known too: whether a
   * way ends may depend on what comes after it.
   */
  complete: boolean;
  /** What of it makes the entries as many as they are, the most first. */
  multiplied: Multiplier[];
  /** The stats it is entered with different values of, which make no more entries for that. */
  apart: string[];
}

export interface ExplorationResult {
  findings: CheckFinding[];
  /** The number of different states looked at, without the stats followed by themselves. */
  states: number;
  /** The same states, each counted once for every combination of those stats seen there. */
  counted: number;
  /** Whether every state was looked at, within the number allowed. */
  complete: boolean;
  /** The sections seen, and the choices seen open, as `section.choice`. */
  entered: ReadonlySet<string>;
  open: ReadonlySet<string>;
  /** The locked choices whose text was seen, as `section.choice`. */
  shut: ReadonlySet<string>;
  /** The sections where some state had nothing to do, and from where some state can end. */
  stuck: ReadonlySet<string>;
  ends: ReadonlySet<string>;
  /** The texts asked about that were seen, by their place. */
  read: ReadonlySet<number>;
  /** What the stats are worth on each page, where a rule ahead still asks about them. */
  spans: ReadonlyMap<string, ReadonlyMap<string, Span>>;
  /** Whether every state of a section was looked at, and whether its dead ends are known too. */
  seen(section: string): boolean;
  known(section: string): boolean;
  /** By chapter, for a book that has them. */
  chapters: ChapterExploration[] | null;
}

/**
 * Which of some texts are shown in some game. It takes less than exploring the book again: it stops
 * once it has seen them all, and does not ask whether games can end.
 */
export const lookForTexts = (story: Story, maxStates: number, texts: readonly TextCondition[]) =>
  searcher(story, maxStates, { texts }).lookForTexts();

/**
 * Explores the story and says what it found. `alreadyReported` holds the sections the links have
 * already shown to be unreachable or without a way to an ending: they are not reported twice.
 */
export function explore(
  story: Story,
  maxStates: number,
  alreadyReported: ReadonlySet<string>,
  options: SearchOptions = {},
): ExplorationResult {
  const explored = searcher(story, maxStates, options);
  const walks = explored.run();
  const findings: CheckFinding[] = [];
  const chapters = chaptersOf(story);
  const inPieces = story.chapters.length > 0 && !options.inOnePiece;

  // What was cut short in a chapter may be missing in those after it; what a game may have found
  // there, in every game that follows.
  const short = walks.map((walk, i) => (walk?.stopped ?? null) !== null || explored.crowded.has(i));
  const first = short.indexOf(true);
  const checked = walks.map((_, i) => first < 0 || (i < first && !explored.memoryMatters));
  const placeOf = (section: string) => (inPieces ? chapters.indexOf(section) : 0);
  const isChecked = (section: string) => checked[placeOf(section)] as boolean;
  const entriesOf = (i: number) => walks[i]?.entries ?? 0;
  const allEntries = (i: number) =>
    !explored.crowded.has(i) && (first < 0 || (i <= first && !explored.memoryMatters));
  short.forEach((cut, i) => {
    if (cut) {
      const chapter = inPieces ? story.chapters[i] : undefined;
      // The entries alone may take all the room there is.
      const full = i > 0 && entriesOf(i) >= explored.mostEntries;
      const { stopped = null, states = 0 } = walks[i] ?? {};
      const { stats, combinations } = explored.follows;
      const details = {
        ...(chapter && { chapter: chapter.id }),
        states: String(stopped === 'work' || stopped === 'memory' ? states : maxStates),
        ...(stopped &&
          stopped !== 'states' && {
            stopped,
            stats: stats.join(', '),
            combinations: String(combinations),
          }),
        ...(full && { entries: String(entriesOf(i)) }),
        ...(full && !allEntries(i) && { moreEntries: 'true' }),
      };
      findings.push(finding('exploration-incomplete', chapter ? `chapters.${i}` : '', details));
    }
  });

  const union = <T>(sets: (ReadonlySet<T> | undefined)[]) =>
    new Set(sets.flatMap((set) => [...(set ?? [])]));
  const entered = union(walks.map((walk) => walk?.entered));
  const open = union(walks.map((walk) => walk?.open));
  const due = union(walks.map((walk) => walk?.due));

  // Those that the links alone show never to come are reported with the story.
  for (const { index } of reachableTimeTriggers(story)) {
    const { id, to } = timeTriggersOf(story)[index] as TimeTrigger;
    // Where it could have worked: the chapters before the one it opens, or its own.
    if (!due.has(index) && isChecked(to)) {
      const details = { threshold: id, target: to };
      findings.push(finding('threshold-never-reached', `calendar.triggers.${index}`, details));
    }
  }
  const missed = new Set<string>();
  story.chapters.forEach(({ id, start }, i) => {
    if (isChecked(start) && !entered.has(start)) {
      missed.add(id);
      findings.push(finding('chapter-never-entered', `chapters.${i}`, { chapter: id }));
    }
  });
  for (const [name, section] of Object.entries(story.sections)) {
    if (!isChecked(name) || (alreadyReported.has(name) && !entered.has(name))) {
      continue;
    }
    if (!entered.has(name)) {
      // Of a chapter never entered, no section is: it has been said.
      if (!missed.has(section.chapter ?? '')) {
        findings.push(finding('section-never-entered', `sections.${name}`));
      }
    } else if (section.type === 'choices') {
      section.choices.forEach((choice, i) => {
        if (!open.has(`${name}.${choice.id}`)) {
          findings.push(finding('choice-never-available', `sections.${name}.choices.${i}`));
        }
      });
    }
  }

  for (const { sectionId, trail } of walks.flatMap((walk) => walk?.locks ?? [])) {
    if (!alreadyReported.has(sectionId)) {
      const details = {
        actions: trail.steps
          ? trail.steps.join(' > ') || 'the start'
          : 'the way there is too long to look for',
        // In a chapter whose ways in were not all gone back along, the example begins with it.
        memory: trail.memory || 'from the beginning of the chapter',
      };
      findings.push(finding('soft-lock', `sections.${sectionId}`, details));
    }
  }
  // Ways only lead on, so the last chapter is known first.
  const complete = [...checked];
  for (let i = complete.length - 1; i >= 0; i -= 1) {
    const ahead = [...(walks[i]?.leadsInto ?? [])];
    complete[i] = checked[i] === true && ahead.every((next) => complete[next]);
  }

  return {
    findings,
    states: walks.reduce((sum, walk) => sum + (walk?.states ?? 0), 0),
    counted: walks.reduce((sum, walk) => sum + (walk?.counted ?? 0), 0),
    complete: first < 0,
    entered,
    open,
    shut: union(walks.map((walk) => walk?.shut)),
    stuck: union(walks.map((walk) => walk?.stuck)),
    ends: union(walks.map((walk) => walk?.ends)),
    read: union(walks.map((walk) => walk?.read)),
    spans: new Map(walks.flatMap((walk) => [...(walk?.spans ?? [])])),
    seen: isChecked,
    known: (section) => complete[placeOf(section)] as boolean,
    chapters: inPieces
      ? story.chapters.map((chapter, i) => ({
          id: chapter.id,
          states: walks[i]?.states ?? 0,
          counted: walks[i]?.counted ?? 0,
          entries: entriesOf(i),
          entriesCounted: walks[i]?.entriesCounted ?? 0,
          allEntries: allEntries(i),
          seen: checked[i] as boolean,
          complete: complete[i] as boolean,
          multiplied: multipliers(chapter, explored.entriesOf(i)),
          apart: explored.variedIn(i),
        }))
      : null,
  };
}
