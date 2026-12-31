/**
 * Plays the book with the engine itself, taking every choice and every outcome of the dice, in a
 * first game and in the games that follow with the memory of earlier ones. It finds what the links
 * alone cannot show: what is never open to the reader, and where no ending can be reached from.
 *
 * Only what the rules can tell apart is kept of each state (see `abstraction`), and the search stops
 * at a number of states: then only what is certain is reported, along with a warning.
 *
 * A book in chapters is explored one chapter at a time, from the states the chapters before really
 * lead to. That is exact: a chapter is entered through one section and never gone back to, so all
 * that comes after depends on the state it is entered in alone. Only those states are kept from a
 * chapter to the next, and the number of states allowed is for each chapter.
 */
import { chaptersOf } from '../chapters';
import { emptyMemory } from '../memory';
import type { Story, TimeTrigger } from '../schema';
import type { Action, GameMemory, GameState } from '../state';
import { isDue, timeTriggersOf } from '../time';
import { abstraction } from './abstraction';
import { faces, highest, lowest, riggedEngine } from './dice';
import { multipliers, type Multiplier } from './entries';
import { finding, type CheckFinding } from './findings';
import { reachableTimeTriggers } from './graph';

export const DEFAULT_MAX_STATES = 1_000_000;

/**
 * The throws that give every outcome the dice allow. An outcome depends on the totals in one
 * direction only, so the lowest and the highest ones decide whether it can happen; a combat round
 * can also end even, which needs equal totals.
 */
function throwsFor(story: Story, state: GameState, action: Action): number[][][] {
  const section = story.sections[state.sectionId];
  if (action.type === 'roll' && section?.type === 'check') {
    return [[lowest(section.check.dice)], [highest(section.check.dice)]];
  }
  if (action.type === 'attack' && section?.type === 'combat' && story.combat) {
    const { dice, attackStat } = story.combat;
    const low = lowest(dice);
    const high = highest(dice);
    const throws = [
      [high, low],
      [low, high],
    ];
    // Hero and enemy end even when their dice differ by the difference of their attacks.
    const gap = section.enemy.attack - (state.stats[attackStat] ?? 0);
    if (Math.abs(gap) <= dice.count * (dice.sides - 1)) {
      throws.push([
        faces(dice, dice.count + Math.max(gap, 0)),
        faces(dice, dice.count + Math.max(-gap, 0)),
      ]);
    }
    return throws;
  }
  return [[]];
}

/**
 * Equal states give equal keys: everything the reducer keeps that can differ is here, and the
 * properties of a state are always built in the same order.
 */
function keyOf(state: GameState): string {
  return JSON.stringify([
    state.sectionId,
    Object.values(state.stats),
    state.inventory,
    state.keywords,
    state.visited,
    state.calendar && [state.calendar.day, state.calendar.slot],
    state.arrival && [state.arrival.firstInRun, state.arrival.firstEver],
    state.enemyHealth,
    state.redirects,
    state.servedTriggers,
    state.memory.endings,
    state.memory.secrets,
    state.memory.visited,
  ]);
}

/** How an action reads in the example path of a finding. */
function label(action: Action, after: GameState): string {
  if (action.type === 'choose') {
    return action.choice;
  }
  if (after.lastRoll?.kind === 'check') {
    return `roll (${after.lastRoll.success ? 'success' : 'failure'})`;
  }
  if (after.lastRoll?.kind === 'combat-round') {
    const hit = { hero: 'lost', enemy: 'won', none: 'even' }[after.lastRoll.damaged ?? 'none'];
    return `attack (${hit})`;
  }
  return action.type;
}

/** What a game did to get somewhere, last thing first. Games share the part they have in common. */
interface Trail {
  before: Trail | null;
  by: string;
}

interface Node {
  state: GameState | undefined;
  sectionId: string;
  /** How the state was first reached: from which one (none at the start), and by doing what. */
  from: number;
  by: string;
  trail: Trail | null | undefined;
  /** What the game it belongs to started with, in words. */
  memory: string;
  /** States of the same chapter that lead here. */
  before: number[];
  /** An ending, a way to an ending in a later chapter, or outcomes not all looked at. */
  mayEnd: boolean;
}

/** A state a chapter is entered in, and how the first game that did got there. */
interface Entry {
  state: GameState;
  trail: Trail;
  memory: string;
}

function describeMemory({ endings, secrets, visited }: GameMemory): string {
  const parts = [
    ...(endings.length > 0 ? [`after the endings ${endings.join(', ')}`] : []),
    ...(secrets.length > 0 ? [`knowing ${secrets.join(', ')}`] : []),
    ...(visited.length > 0 ? [`having visited ${visited.join(', ')}`] : []),
  ];
  return parts.join(', ') || 'a first game';
}

/** A dead end: the first state found in a section from which there is no way to an ending. */
interface Lock {
  sectionId: string;
  trail: Trail | null;
  memory: string;
}

/** What is known of a chapter once it has been explored; its states are not kept. */
interface Walk {
  states: number;
  /** How many different states it was entered in. */
  entries: number;
  complete: boolean;
  entered: Set<string>;
  /** Choices seen open, as `section.choice`. */
  open: Set<string>;
  /** The thresholds on the calendar whose moment has come where they work, by their place. */
  due: Set<number>;
  /** The keys of the entries of later chapters it leads to, and those chapters. */
  leadsTo: Set<string>;
  leadsInto: Set<number>;
  /** The keys of its own entries from which no ending can be reached. */
  doomed: string[];
  locks: Lock[];
}

export interface ExploreOptions {
  /** Forget what nothing ahead can ask about. On unless turned off, as tests do to compare. */
  liveness?: boolean;
  /** Explore a book in chapters as if it had none, as tests do to compare. */
  inOnePiece?: boolean;
}

/** The states from which an ending can be reached, as far as is known. */
function canEnd(nodes: Node[]): boolean[] {
  const result = nodes.map((node) => node.mayEnd);
  const queue = nodes.flatMap((node, id) => (node.mayEnd ? [id] : []));
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    for (const earlier of nodes[id]?.before ?? []) {
      if (!result[earlier]) {
        result[earlier] = true;
        queue.push(earlier);
      }
    }
  }
  return result;
}

const described = (trail: Trail | null): string => {
  const steps: string[] = [];
  for (let at = trail; at; at = at.before) {
    steps.push(at.by);
  }
  return steps.reverse().join(' > ') || 'the start';
};

/** The games of a book, explored chapter by chapter. */
function explorer(story: Story, maxStates: number, options: ExploreOptions) {
  const { engine, reduce } = riggedEngine(story);
  const forget = abstraction(story, options.liveness ?? true);
  const chapters = chaptersOf(story);
  const count = options.inOnePiece ? 1 : Math.max(story.chapters.length, 1);
  const pieceOf = (section: string) => (count === 1 ? 0 : chapters.indexOf(section));
  const timed = timeTriggersOf(story);

  /** What games start with: whatever any game has found, finished or not, a next one may know. */
  const memories: GameMemory[] = [emptyMemory(story.id)];
  const known = new Set<string>();
  /** The states each chapter after the first is entered in, by key, in the order they were found. */
  const entries = Array.from({ length: count }, () => new Map<string, Entry>());
  /** The chapters with more entries than the states allowed. */
  const crowded = new Set<number>();

  /**
   * Explores a chapter from all that is known to lead into it. `doomed` are the entries of later
   * chapters known to have no way to an ending.
   */
  const walk = (piece: number, doomed: ReadonlySet<string>): Walk => {
    const nodes: Node[] = [];
    const ids = new Map<string, number>();
    const starts = new Map<string, number>();
    const entered = new Set<string>();
    const open = new Set<string>();
    const due = new Set<number>();
    const leadsTo = new Set<string>();
    const leadsInto = new Set<number>();
    let complete = true;

    const trailOf = (id: number): Trail | null => {
      const steps: Node[] = [];
      let node = nodes[id];
      while (node && node.trail === undefined) {
        steps.push(node);
        node = nodes[node.from];
      }
      let trail = node?.trail ?? null;
      for (const step of steps.reverse()) {
        trail = { before: trail, by: step.by };
        step.trail = trail;
      }
      return trail;
    };

    const noteTime = ({ sectionId, calendar }: GameState) => {
      timed.forEach((trigger, index) => {
        if (chapters.works(trigger.to, sectionId) && isDue(story, calendar, trigger)) {
          due.add(index);
        }
      });
    };

    /** The id of a state, or undefined when there is no room for a new one. */
    const add = (
      state: GameState,
      key: string,
      how: Pick<Node, 'from' | 'by' | 'trail' | 'memory'>,
    ): number | undefined => {
      const seen = ids.get(key);
      if (seen !== undefined) {
        return seen;
      }
      if (nodes.length >= maxStates) {
        complete = false;
        return undefined;
      }
      const id = nodes.length;
      ids.set(key, id);
      entered.add(state.sectionId);
      nodes.push({
        ...how,
        state,
        sectionId: state.sectionId,
        before: [],
        mayEnd: state.status === 'ended',
      });
      const memoryKey = JSON.stringify(state.memory);
      if (!known.has(memoryKey)) {
        known.add(memoryKey);
        memories.push(state.memory);
      }
      return id;
    };
    const enter = (state: GameState, key: string, trail: Trail | null, memory: string) => {
      const id = add(state, key, { from: -1, by: '', trail, memory });
      if (id !== undefined) {
        starts.set(key, id);
      }
    };

    /** Whether the game may still end, going on in another chapter from there. */
    const leave = (state: GameState, key: string, from: number, by: string): boolean => {
      const next = pieceOf(state.sectionId);
      const there = entries[next] as Map<string, Entry>;
      leadsInto.add(next);
      if (!there.has(key)) {
        if (there.size >= maxStates) {
          crowded.add(next);
          return true;
        }
        const { memory } = nodes[from] as Node;
        there.set(key, { state, trail: { before: trailOf(from), by }, memory });
      }
      leadsTo.add(key);
      return !doomed.has(key);
    };

    let started = 0;
    if (piece > 0) {
      for (const [key, { state, trail, memory }] of entries[piece] as Map<string, Entry>) {
        enter(state, key, trail, memory);
      }
    }
    for (let id = 0; ; id += 1) {
      while (piece === 0 && id >= nodes.length && started < memories.length) {
        const memory = memories[started] as GameMemory;
        started += 1;
        const reached = engine.start({ seed: 0, memory });
        noteTime(reached);
        const state = forget.state(reached);
        enter(state, keyOf(state), null, describeMemory(memory));
      }
      const node = nodes[id];
      if (!node?.state) {
        break;
      }
      const { state } = node;
      node.state = undefined;

      for (const available of engine.actions(state)) {
        const action: Action =
          available.type === 'answer' ? { type: 'answer', value: 'x' } : available;
        if (action.type === 'choose') {
          open.add(`${state.sectionId}.${action.choice}`);
        }
        for (const dice of throwsFor(story, state, action)) {
          const reached = reduce(state, action, dice);
          noteTime(reached);
          const by = label(action, reached);
          const after = forget.state(reached);
          const key = keyOf(after);
          if (pieceOf(after.sectionId) !== piece) {
            node.mayEnd = leave(after, key, id, by) || node.mayEnd;
            continue;
          }
          const next = add(after, key, { from: id, by, trail: undefined, memory: node.memory });
          if (next === undefined) {
            node.mayEnd = true;
          } else {
            nodes[next]?.before.push(id);
          }
        }
      }
    }

    const ending = canEnd(nodes);
    const locks = new Map<string, Lock>();
    // States are numbered as they were found, so the first of a section has the shortest path.
    nodes.forEach(({ sectionId, memory }, id) => {
      if (!ending[id] && !locks.has(sectionId)) {
        locks.set(sectionId, { sectionId, trail: trailOf(id), memory });
      }
    });
    return {
      states: nodes.length,
      entries: starts.size,
      complete,
      entered,
      open,
      due,
      leadsTo,
      leadsInto,
      doomed: [...starts].flatMap(([key, id]) => (ending[id] ? [] : [key])),
      locks: [...locks.values()],
    };
  };

  /**
   * Explores the chapters in order, each from all its entries. What a later chapter lets a game
   * find may start new games, which may enter the chapters in new states: it is done again, for the
   * chapters with something new, until there is nothing new. Then, from the last chapter back, those
   * that lead to an entry with no way to an ending are looked at again knowing it.
   */
  const run = (): (Walk | null)[] => {
    const walks = Array.from({ length: count }, (): Walk | null => null);
    const walkedWith = walks.map(() => 0);
    const given = (piece: number) => (piece === 0 ? memories.length : (entries[piece]?.size ?? 0));
    const none = new Set<string>();
    for (let again = true; again;) {
      again = false;
      for (let piece = 0; piece < count; piece += 1) {
        if (given(piece) !== walkedWith[piece]) {
          again = true;
          walks[piece] = walk(piece, none);
          walkedWith[piece] = given(piece);
        }
      }
    }
    const doomed = new Set<string>();
    for (let piece = count - 1; piece >= 0; piece -= 1) {
      let found = walks[piece];
      if (found && [...doomed].some((key) => found?.leadsTo.has(key))) {
        found = walk(piece, doomed);
        walks[piece] = found;
      }
      found?.doomed.forEach((key) => doomed.add(key));
    }
    return walks;
  };

  return {
    run,
    crowded,
    entriesOf: (piece: number) => [...(entries[piece]?.values() ?? [])].map(({ state }) => state),
    /** Whether what games have found can change anything in those that follow. */
    memoryMatters:
      JSON.stringify(forget.memory(emptyMemory(story.id))) !==
      JSON.stringify(
        forget.memory({
          ...emptyMemory(story.id),
          endings: Object.keys(story.endings),
          secrets: Object.keys(story.secrets),
          visited: Object.keys(story.sections),
        }),
      ),
  };
}

/** What was done to explore a chapter. */
export interface ChapterExploration {
  id: string;
  states: number;
  /** In how many different states it is entered: for the first, with how many memories. */
  entries: number;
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
}

export interface ExplorationResult {
  findings: CheckFinding[];
  /** The number of different states looked at. */
  states: number;
  /** Whether every state was looked at, within the number allowed. */
  complete: boolean;
  /** The sections seen, and the choices seen open, as `section.choice`. */
  entered: ReadonlySet<string>;
  open: ReadonlySet<string>;
  /** By chapter, for a book that has them. */
  chapters: ChapterExploration[] | null;
}

/**
 * Explores the story and says what it found. `alreadyReported` holds the sections the links have
 * already shown to be unreachable or without a way to an ending: they are not reported twice.
 */
export function explore(
  story: Story,
  maxStates: number,
  alreadyReported: ReadonlySet<string>,
  options: ExploreOptions = {},
): ExplorationResult {
  const explored = explorer(story, maxStates, options);
  const walks = explored.run();
  const findings: CheckFinding[] = [];
  const chapters = chaptersOf(story);
  const inPieces = story.chapters.length > 0 && !options.inOnePiece;

  // What was cut short in a chapter may be missing in those after it; what a game may have found
  // there, in every game that follows.
  const short = walks.map((walk, i) => (walk ? !walk.complete : false) || explored.crowded.has(i));
  const first = short.indexOf(true);
  const checked = walks.map((_, i) => first < 0 || (i < first && !explored.memoryMatters));
  const isChecked = (section: string) =>
    checked[inPieces ? chapters.indexOf(section) : 0] as boolean;
  const entriesOf = (i: number) => walks[i]?.entries ?? 0;
  const allEntries = (i: number) =>
    !explored.crowded.has(i) && (first < 0 || (i <= first && !explored.memoryMatters));
  short.forEach((cut, i) => {
    if (cut) {
      const chapter = inPieces ? story.chapters[i] : undefined;
      // The entries alone may take all the room there is.
      const full = i > 0 && entriesOf(i) >= maxStates;
      const details = {
        ...(chapter && { chapter: chapter.id }),
        states: String(maxStates),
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

  for (const { sectionId, trail, memory } of walks.flatMap((walk) => walk?.locks ?? [])) {
    if (!alreadyReported.has(sectionId)) {
      const details = { actions: described(trail), memory };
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
    complete: first < 0,
    entered,
    open,
    chapters: inPieces
      ? story.chapters.map((chapter, i) => ({
          id: chapter.id,
          states: walks[i]?.states ?? 0,
          entries: entriesOf(i),
          allEntries: allEntries(i),
          seen: checked[i] as boolean,
          complete: complete[i] as boolean,
          multiplied: multipliers(chapter, explored.entriesOf(i)),
        }))
      : null,
  };
}
