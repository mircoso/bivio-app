/**
 * Plays the book with the engine itself, taking every choice and every outcome of the dice, in a
 * first game and in the games that follow with the memory of earlier ones. It finds what the links
 * alone cannot show: what is never open to the reader, and where no ending can be reached from.
 *
 * Only what the rules can tell apart is kept of each state (see `abstraction`), and the search stops
 * at a number of states: then only what is certain is reported, along with a warning.
 */
import { emptyMemory } from '../memory';
import type { Story, TimeTrigger } from '../schema';
import type { Action, GameMemory, GameState } from '../state';
import { isDue, timeTriggersOf } from '../time';
import { abstraction } from './abstraction';
import { faces, highest, lowest, riggedEngine } from './dice';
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

interface Node {
  state: GameState | undefined;
  sectionId: string;
  /** How the state was first reached: from which one (none for a new game), and by doing what. */
  from: number;
  by: string;
  /** What the game it belongs to started with, in words. */
  memory: string;
  /** States of the same game that lead here. */
  before: number[];
  /** An ending, or a state whose outcomes have not all been looked at. */
  mayEnd: boolean;
}

function describeMemory({ endings, secrets, visited }: GameMemory): string {
  const parts = [
    ...(endings.length > 0 ? [`after the endings ${endings.join(', ')}`] : []),
    ...(secrets.length > 0 ? [`knowing ${secrets.join(', ')}`] : []),
    ...(visited.length > 0 ? [`having visited ${visited.join(', ')}`] : []),
  ];
  return parts.join(', ') || 'a first game';
}

interface Exploration {
  nodes: Node[];
  entered: Set<string>;
  /** Choices seen open, as `section.choice`. */
  open: Set<string>;
  /** The thresholds on the calendar whose moment has come in some state, by their place. */
  due: Set<number>;
  complete: boolean;
}

function walkStates(story: Story, maxStates: number, options: ExploreOptions): Exploration {
  const { engine, reduce: reduceWith } = riggedEngine(story);
  const forget = abstraction(story, options.liveness ?? true);

  const nodes: Node[] = [];
  const ids = new Map<string, number>();
  const memories = new Set<string>();
  const newMemories: GameMemory[] = [];
  const entered = new Set<string>();
  const open = new Set<string>();
  const due = new Set<number>();
  let complete = true;

  /** The id of a state, or undefined when there is no room for a new one. */
  const add = (
    reached: GameState,
    from: number,
    by: string,
    memory = nodes[from]?.memory ?? '',
  ): number | undefined => {
    timeTriggersOf(story).forEach((trigger, index) => {
      if (isDue(story, reached.calendar, trigger)) {
        due.add(index);
      }
    });
    const state = forget.state(reached);
    const key = keyOf(state);
    const known = ids.get(key);
    if (known !== undefined) {
      return known;
    }
    if (nodes.length >= maxStates) {
      complete = false;
      return undefined;
    }
    const id = nodes.length;
    ids.set(key, id);
    entered.add(state.sectionId);
    nodes.push({
      state,
      sectionId: state.sectionId,
      from,
      by,
      memory,
      before: [],
      mayEnd: state.status === 'ended',
    });
    // Whatever this game has found, the next one starts with it, finished or not.
    const memoryKey = JSON.stringify(state.memory);
    if (!memories.has(memoryKey)) {
      memories.add(memoryKey);
      newMemories.push(state.memory);
    }
    return id;
  };

  const startGame = (memory: GameMemory) => {
    add(engine.start({ seed: 0, memory }), -1, '', describeMemory(memory));
  };

  startGame(emptyMemory(story.id));

  for (let id = 0; ; id += 1) {
    while (id >= nodes.length && newMemories.length > 0) {
      startGame(newMemories.shift() as GameMemory);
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
        const after = reduceWith(state, action, dice);
        const next = add(after, id, label(action, after));
        if (next === undefined) {
          node.mayEnd = true;
        } else {
          nodes[next]?.before.push(id);
        }
      }
    }
  }
  return { nodes, entered, open, due, complete };
}

export interface ExploreOptions {
  /** Forget what nothing ahead can ask about. On unless turned off, as tests do to compare. */
  liveness?: boolean;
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

function pathTo(nodes: Node[], id: number): string {
  const steps: string[] = [];
  for (let node = nodes[id]; node && node.from >= 0; node = nodes[node.from]) {
    steps.unshift(node.by);
  }
  return steps.join(' > ') || 'the start';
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
  const { nodes, entered, open, due, complete } = walkStates(story, maxStates, options);
  const findings: CheckFinding[] = [];

  if (!complete) {
    findings.push(finding('exploration-incomplete', '', { states: String(maxStates) }));
  } else {
    // Those that the links alone show never to come are reported with the story.
    const possible = reachableTimeTriggers(story);
    for (const { index } of possible) {
      if (!due.has(index)) {
        const { id, to } = timeTriggersOf(story)[index] as TimeTrigger;
        const details = { threshold: id, target: to };
        findings.push(finding('threshold-never-reached', `calendar.triggers.${index}`, details));
      }
    }
    for (const [name, section] of Object.entries(story.sections)) {
      if (alreadyReported.has(name) && !entered.has(name)) {
        continue;
      }
      if (!entered.has(name)) {
        findings.push(finding('section-never-entered', `sections.${name}`));
      } else if (section.type === 'choices') {
        section.choices.forEach((choice, i) => {
          if (!open.has(`${name}.${choice.id}`)) {
            findings.push(finding('choice-never-available', `sections.${name}.choices.${i}`));
          }
        });
      }
    }
  }

  const ending = canEnd(nodes);
  const locked = new Set<string>();
  // States are numbered as they were found, so the first of a section has the shortest path.
  nodes.forEach((node, id) => {
    const { sectionId, memory } = node;
    if (!ending[id] && !locked.has(sectionId) && !alreadyReported.has(sectionId)) {
      locked.add(sectionId);
      const details = { actions: pathTo(nodes, id), memory };
      findings.push(finding('soft-lock', `sections.${sectionId}`, details));
    }
  });
  return { findings, states: nodes.length, complete, entered, open };
}
