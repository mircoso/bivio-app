/**
 * The search of every state of a book, chapter by chapter, for `explore`. A state here is all that
 * the rules can tell apart (see `abstraction`) but for the stats followed by themselves (see
 * `numbers`): with each state goes the set of the combinations of their values that games bring
 * there. A combination goes through a state once; what comes late goes on by itself.
 */
import { chaptersOf } from '../chapters';
import { holds } from '../conditions';
import { emptyMemory } from '../memory';
import type { Story } from '../schema';
import type { Action, GameMemory, GameState } from '../state';
import { isDue, timeTriggersOf } from '../time';
import { abstraction, askedStats, type TextCondition } from './abstraction';
import { each, has, isEmpty, least, put, Row, send, sentTo, Sets, size as sizeOf } from './bits';
import { faces, highest, lowest, riggedEngine } from './dice';
import { writing } from './keys';
import { apartStats, numbers, type Part, type Way } from './numbers';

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

function describeMemory({ endings, secrets, visited }: GameMemory): string {
  const parts = [
    ...(endings.length > 0 ? [`after the endings ${endings.join(', ')}`] : []),
    ...(secrets.length > 0 ? [`knowing ${secrets.join(', ')}`] : []),
    ...(visited.length > 0 ? [`having visited ${visited.join(', ')}`] : []),
  ];
  return parts.join(', ') || 'a first game';
}

/** The combinations a chapter is entered with in a state, which is kept by its key. */
type Entry = Uint32Array;

/** What a game did to get somewhere: from the start, or from an entry of a chapter until known. */
interface Trail {
  /** Null when it was not found within the limit: that there is one is known all the same. */
  steps: string[] | null;
  /** What the game started with, in words. */
  memory: string;
  /** The entry what came before is still to be told of, by its key, and with which combination. */
  entry: { key: string; combination: number } | null;
}

/** A dead end: the first state found in a section from which there is no way to an ending. */
export interface Lock {
  sectionId: string;
  trail: Trail;
}

/** The least and the most a stat is worth on a page. */
export interface Span {
  least: number;
  most: number;
  /** From there up the rules tell nothing apart: it may be worth more. */
  orMore: boolean;
}

/**
 * How far a search goes besides the states it is allowed. With the stats followed by themselves a
 * state can be gone through again and again, each time with other values, and takes more room: the
 * number of states alone would bound neither the time nor the memory.
 */
export interface Limits {
  /**
   * The work of going through states again, in units of about three billionths of a second. The
   * first time each state is played is not counted, since the number of states bounds that.
   */
  work: number;
  /** The bytes of the sets of combinations and of the moves, which are most of the memory. */
  bytes: number;
  /** How many steps to go back looking for the example of a dead end. */
  example: number;
}

/** For each state allowed: as many as allow about three minutes with a million of them. */
const WORK_PER_STATE = 60_000;
/** Below this many states the work allowed is no less. */
const FEW_STATES = 10_000;
/** In units of work, what takes as long as moving 32 combinations: a move, and playing a way. */
const MOVE_WORK = 80;
const PLAY_WORK = 3000;
/** What a move takes, in bytes, with its place among those into a state. */
const MOVE_BYTES = 20;
/** What the entry of a chapter takes, besides its combinations. */
const ENTRY_BYTES = 200;

export const limitsFor = (maxStates: number): Limits => ({
  work: WORK_PER_STATE * Math.max(FEW_STATES, maxStates),
  bytes: 2 ** 31,
  example: 2_000_000,
});

/** Why a search stopped before its end. */
export type Stopped = 'states' | 'work' | 'memory';

/** What is known of a chapter once it has been explored; its states are not kept. */
export interface Walk {
  states: number;
  /** The same states, each counted once for every combination games bring there. */
  counted: number;
  /** How many different states it was entered in, and counting the combinations. */
  entries: number;
  entriesCounted: number;
  /** What stopped it before every state was looked at, and all that comes of them was known. */
  stopped: Stopped | null;
  entered: Set<string>;
  /** Choices seen open, as `section.choice`. */
  open: Set<string>;
  /** Choices whose text for when they are locked was seen, in the same way. */
  shut: Set<string>;
  /** Sections where a state had nothing to do, and those from where some state can end. */
  stuck: Set<string>;
  ends: Set<string>;
  /** The texts asked about that were seen, by their place. */
  read: Set<number>;
  /** The thresholds on the calendar whose moment has come where they work, by their place. */
  due: Set<number>;
  /** For each section, the stats that still matter there. */
  spans: Map<string, Map<string, Span>>;
  /** The keys of the entries of later chapters it leads to, and those chapters. */
  leadsTo: Set<string>;
  leadsInto: Set<number>;
  /** Of its own entries, by key, the combinations from which no ending can be reached. */
  doomed: Map<string, Uint32Array>;
  locks: Lock[];
}

export interface SearchOptions {
  /** Forget what nothing ahead can ask about. On unless turned off, as tests do to compare. */
  liveness?: boolean;
  /** Explore a book in chapters as if it had none, as tests do to compare. */
  inOnePiece?: boolean;
  /** Follow the stats that can be by themselves. On unless turned off, as tests do to compare. */
  apart?: boolean;
  /** Conditions of texts to look for in every state. */
  texts?: readonly TextCondition[];
  /** Other limits than those that go with the states allowed, as tests have. */
  limits?: Partial<Limits>;
}

/** Things that come up again and again, each with a number. */
function numbered<T>() {
  const ids = new Map<T, number>();
  const all: T[] = [];
  return {
    of: (id: number) => all[id] as T,
    id: (thing: T): number => {
      let id = ids.get(thing);
      if (id === undefined) {
        id = all.push(thing) - 1;
        ids.set(thing, id);
      }
      return id;
    },
  };
}

/** Takes out of a set those of a part. */
function remove(from: Uint32Array, mask: Uint32Array | null): void {
  for (let i = 0; i < from.length; i += 1) {
    from[i] = mask === null ? 0 : (from[i] as number) & ~(mask[i] as number);
  }
}

/** Where a move goes that leads to a state there was no room for. */
const LOST = -1;

/** The games of a book, explored chapter by chapter. */
export function searcher(story: Story, maxStates: number, options: SearchOptions) {
  const texts = options.texts ?? [];
  const stats = options.apart === false ? [] : apartStats(story, askedStats(story, texts));
  const ceilings = askedStats(story, texts);
  const forget = abstraction(story, {
    forgetting: options.liveness ?? true,
    apart: new Set(stats.map(({ name }) => name)),
    texts,
  });
  const follow = numbers(story, stats, forget.keeps, texts);
  const following = stats.length > 0;
  const { engine, reduce } = riggedEngine(story, following ? follow.watch : undefined);
  const size = follow.size;
  const words = Math.ceil(size / 32);
  const setBytes = words * 4;
  const limits = { ...limitsFor(maxStates), ...options.limits };
  /** The most entries a chapter can have. */
  const mostEntries = Math.min(
    maxStates,
    Math.max(1, Math.floor(limits.bytes / (setBytes + ENTRY_BYTES))),
  );

  const { write: keyOf, read: stateOf } = writing(story);
  const chapters = chaptersOf(story);
  const count = options.inOnePiece ? 1 : Math.max(story.chapters.length, 1);
  const pieceOf = (section: string) => (count === 1 ? 0 : chapters.indexOf(section));
  const timed = timeTriggersOf(story);
  const textsOf = new Map<string, number[]>();
  texts.forEach(({ section }, i) => textsOf.set(section, [...(textsOf.get(section) ?? []), i]));
  /** The sections with a choice that says something when it is locked. */
  const telling = new Set(
    Object.entries(story.sections).flatMap(([name, section]) =>
      section.type === 'choices' && section.choices.some((choice) => choice.lockedTextKey)
        ? [name]
        : [],
    ),
  );
  /** The stats that stay in the states. */
  const inStates = [...ceilings.keys()].filter((name) => !stats.some((stat) => stat.name === name));

  /** What games start with: whatever any game has found, finished or not, a next one may know. */
  const memories: GameMemory[] = [emptyMemory(story.id)];
  const known = new Set<string>();
  /** The states each chapter after the first is entered in, by key, in the order they were found. */
  const entries = Array.from({ length: count }, () => new Map<string, Entry>());
  /** How many times something new was found to lead into each chapter. */
  const news = entries.map(() => 0);
  /** The chapters with more entries than the states allowed. */
  const crowded = new Set<number>();

  /** When only the texts are looked for, those not seen yet. */
  let unread: Set<number> | null = null;

  /**
   * Explores a chapter from all that is known to lead into it. `doomed` are the entries of later
   * chapters known to have no way to an ending, and `wanted` the trails whose beginning may be in
   * this chapter: it is added to them.
   */
  const walk = (
    piece: number,
    doomed: ReadonlyMap<string, Uint32Array> = new Map(),
    wanted: readonly Trail[] = [],
  ): Walk => {
    const entered = new Set<string>();
    const open = new Set<string>();
    const shut = new Set<string>();
    const stuck = new Set<string>();
    const read = new Set<number>();
    const due = new Set<number>();
    const spans = new Map<string, Map<string, Span>>();
    const leadsInto = new Set<number>();
    let stopped: Stopped | null = null;
    let work = 0;

    // Of each state, by its number. They are numbered as they are found.
    const ids = new Map<string, number>();
    /**
     * Their keys, from which a state is read again to be played: as objects, millions of them
     * would not fit in the memory.
     */
    const written: string[] = [];
    const sections: string[] = [];
    const depths = new Row();
    const ended = new Row();
    const reached = new Sets(words);
    /** How many combinations its cells, below, are about; and the last of them. */
    const covered = new Row();
    const lastCell = new Row();
    /** Where among the `waiting` sets are the combinations still to go on from it. */
    const slots = new Row();
    let waiting = new Sets(words);
    const spare: number[] = [];
    let slotsMade = 0;
    const queue = new Row();

    // A cell is a state with the combinations that do the same there; its moves follow each other.
    const cellNode = new Row();
    const cellBefore = new Row();
    const cellMoves = new Row();
    const cellPart = new Row();
    const parts = numbered<Part>();
    const moveCell = new Row();
    const moveTo = new Row();
    const moveBy = new Row();
    const moveTable = new Row();
    const tables = numbered<Uint16Array | null>();
    const labels = numbered<string>();
    const maskOf = (cell: number) => parts.of(cellPart.at(cell)).mask;
    const tableOf = (move: number) => tables.of(moveTable.at(move));

    /** The entries of later chapters it leads to; a move to one goes to -2 and below. */
    const outs: { key: string; entry: Entry; piece: number }[] = [];
    const outIds = new Map<string, number>();
    const starts = new Map<number, { key: string; combinations: Uint32Array; memory: string }>();

    const noteTime = ({ sectionId, calendar }: GameState) => {
      timed.forEach((trigger, index) => {
        if (chapters.works(trigger.to, sectionId) && isDue(story, calendar, trigger)) {
          due.add(index);
        }
      });
    };

    /** The stats followed by themselves that still matter in a section, by their place. */
    const matter = new Map<string, Set<number>>();
    const noteSpan = (section: string, stat: string, value: number) => {
      const here = spans.get(section) ?? new Map<string, Span>();
      spans.set(section, here);
      const span = here.get(stat) ?? { least: value, most: value, orMore: false };
      here.set(stat, {
        least: Math.min(span.least, value),
        most: Math.max(span.most, value),
        orMore: span.orMore || value === ceilings.get(stat)?.ceiling,
      });
    };

    /** The number of a state, or `LOST` when there is no room for a new one. */
    const add = (state: GameState, key: string, depth: number): number => {
      const seen = ids.get(key);
      if (seen !== undefined) {
        return seen;
      }
      if (written.length >= maxStates) {
        stopped ??= 'states';
        return LOST;
      }
      const id = written.length;
      ids.set(key, id);
      entered.add(state.sectionId);
      written.push(key);
      sections.push(state.sectionId);
      depths.push(depth);
      ended.push(state.status === 'ended' ? 1 : 0);
      covered.push(0);
      lastCell.push(-1);
      slots.push(-1);
      for (const stat of inStates) {
        if (forget.keeps(state, stat)) {
          noteSpan(state.sectionId, stat, state.stats[stat] as number);
        }
      }
      stats.forEach(({ name }, i) => {
        if (forget.keeps(state, name)) {
          const here = matter.get(state.sectionId) ?? new Set();
          matter.set(state.sectionId, here.add(i));
        }
      });
      const memoryKey = JSON.stringify(state.memory);
      if (!known.has(memoryKey)) {
        known.add(memoryKey);
        memories.push(state.memory);
      }
      return id;
    };

    /** Brings combinations to a state: those it has not seen wait to go on. */
    const bring = (id: number, combinations: Uint32Array) => {
      const chunk = reached.chunk(id);
      const offset = reached.offset(id);
      let slot = slots.at(id);
      let room = slot < 0 ? null : waiting.view(slot);
      for (let i = 0; i < words; i += 1) {
        const there = chunk[offset + i] as number;
        const fresh = (combinations[i] as number) & ~there;
        if (fresh === 0) {
          continue;
        }
        if (!room) {
          slot = spare.pop() ?? (slotsMade += 1) - 1;
          slots.set(id, slot);
          room = waiting.view(slot);
          queue.push(id);
        }
        chunk[offset + i] = there | fresh;
        room[i] = (room[i] as number) | fresh;
      }
    };

    /** The same, for an entry of a later chapter. */
    const bringOut = (out: number, combinations: Uint32Array) => {
      const { entry, piece: next } = outs[out] as (typeof outs)[number];
      let fresh = false;
      combinations.forEach((word, i) => {
        const there = entry[i] as number;
        fresh ||= (word & ~there) !== 0;
        entry[i] = there | word;
      });
      news[next] = (news[next] as number) + (fresh ? 1 : 0);
    };

    /** Where a move to another chapter goes, as it is written in the moves. */
    const leave = (state: GameState, key: string): number => {
      const next = pieceOf(state.sectionId);
      const there = entries[next] as Map<string, Entry>;
      leadsInto.add(next);
      let out = outIds.get(key);
      if (out === undefined) {
        let entry = there.get(key);
        if (!entry) {
          if (there.size >= mostEntries) {
            crowded.add(next);
            return LOST;
          }
          entry = new Uint32Array(words);
          there.set(key, entry);
        }
        out = outs.push({ key, entry, piece: next }) - 1;
        outIds.set(key, out);
      }
      return -2 - out;
    };

    const image = new Uint32Array(words);
    const some = new Uint32Array(words);

    /** Sends on those of the combinations that a cell is about. */
    const goOn = (cell: number, combinations: Uint32Array) => {
      const mask = maskOf(cell);
      let any = 0;
      for (let i = 0; i < words; i += 1) {
        some[i] = (combinations[i] as number) & (mask === null ? -1 : (mask[i] as number));
        any |= some[i] as number;
      }
      if (any === 0) {
        return;
      }
      const from = cellMoves.at(cell);
      const end = cell + 1 < cellPart.length ? cellMoves.at(cell + 1) : moveTo.length;
      const each = sizeOf(some);
      work += (end - from) * (words + MOVE_WORK);
      let sent: Uint16Array | null | undefined;
      for (let move = from; move < end; move += 1) {
        const to = moveTo.at(move);
        if (to === LOST) {
          continue;
        }
        const table = tableOf(move);
        if (table !== sent && table !== null) {
          image.fill(0);
          send(some, table, image);
          work += each;
          sent = table;
        }
        const moved = table === null ? some : image;
        if (to >= 0) {
          bring(to, moved);
        } else {
          bringOut(-2 - to, moved);
        }
      }
    };

    /** Plays a combination in a state, and makes a cell of those that do the same. */
    const play = (id: number, combination: number): number => {
      const state = follow.give(stateOf(written[id] as string), combination);
      const { sectionId } = state;
      if (following) {
        follow.from(state);
      }
      const cell = cellPart.length;
      cellNode.push(id);
      cellBefore.push(lastCell.at(id));
      lastCell.set(id, cell);
      cellMoves.push(moveTo.length);

      const actions = engine.actions(state);
      if (actions.length === 0 && state.status !== 'ended') {
        stuck.add(sectionId);
      }
      textsOf.get(sectionId)?.forEach((i) => {
        if (holds(story, state, (texts[i] as TextCondition).condition)) {
          read.add(i);
          unread?.delete(i);
        }
      });
      if (telling.has(sectionId)) {
        engine.choices(state).forEach((choice) => {
          if (choice.lockedTextKey !== undefined) {
            shut.add(`${sectionId}.${choice.id}`);
          }
        });
      }

      const ways: Way[] = [];
      for (const available of actions) {
        const action: Action =
          available.type === 'answer' ? { type: 'answer', value: 'x' } : available;
        if (action.type === 'choose') {
          open.add(`${sectionId}.${action.choice}`);
        }
        for (const dice of throwsFor(story, state, action)) {
          if (following) {
            follow.again();
          }
          const after = reduce(state, action, dice);
          noteTime(after);
          const by = label(action, after);
          const way = following ? follow.arrived(after) : null;
          if (way) {
            ways.push(way);
          }
          const kept = forget.state(after);
          const key = keyOf(kept);
          const to =
            pieceOf(kept.sectionId) === piece
              ? add(kept, key, depths.at(id) + 1)
              : leave(kept, key);
          moveCell.push(cell);
          moveTo.push(to);
          moveBy.push(labels.id(by));
          moveTable.push(tables.id(way?.table ?? null));
        }
      }
      if (cellBefore.at(cell) >= 0) {
        work += (moveTo.length - cellMoves.at(cell)) * PLAY_WORK;
      }
      const part = follow.partOf(ways);
      cellPart.push(parts.id(part));
      covered.set(id, covered.at(id) + part.size);
      return cell;
    };

    const enter = (state: GameState, key: string, combinations: Uint32Array, memory: string) => {
      const id = add(state, key, 0);
      if (id !== LOST) {
        const start = starts.get(id);
        if (start) {
          send(combinations, null, start.combinations);
        } else {
          starts.set(id, { key, combinations, memory });
        }
        bring(id, combinations);
      }
    };
    if (piece > 0) {
      for (const [key, combinations] of entries[piece] as Map<string, Entry>) {
        enter(stateOf(key), key, combinations, '');
      }
    }
    const bytes = (sets: number) => sets * setBytes + moveTo.length * MOVE_BYTES;
    /** Notes that it has to stop, once a limit has been gone past. */
    const isOver = (sets: number): boolean => {
      if (work > limits.work) {
        stopped = 'work';
      } else if (bytes(sets) > limits.bytes) {
        stopped = 'memory';
      } else {
        return false;
      }
      return true;
    };
    const now = new Uint32Array(words);
    let started = 0;
    for (let next = 0; unread?.size !== 0 && !isOver(written.length + slotsMade); next += 1) {
      while (piece === 0 && next >= queue.length && started < memories.length) {
        const memory = memories[started] as GameMemory;
        started += 1;
        const first = engine.start({ seed: 0, memory });
        noteTime(first);
        const state = forget.state(first);
        const combinations = new Uint32Array(words);
        put(combinations, follow.combinationOf(first));
        enter(state, keyOf(state), combinations, describeMemory(memory));
      }
      if (next >= queue.length) {
        break;
      }
      const id = queue.at(next);
      const room = waiting.view(slots.at(id));
      now.set(room);
      room.fill(0);
      spare.push(slots.at(id));
      slots.set(id, -1);
      for (let cell = lastCell.at(id); cell >= 0; cell = cellBefore.at(cell)) {
        goOn(cell, now);
        remove(now, maskOf(cell));
      }
      for (let bit = least(now); bit >= 0; bit = least(now)) {
        const cell = play(id, bit);
        goOn(cell, now);
        remove(now, maskOf(cell));
      }
    }

    const nodes = written.length;
    if (unread) {
      // Whether games can end, and with which values, was worked out without the texts.
      return {
        ...{ states: nodes, counted: 0, entries: starts.size, entriesCounted: 0, stopped },
        ...{ entered, open, shut, stuck, ends: new Set(), read, due, spans },
        ...{ leadsTo: new Set(), leadsInto, doomed: new Map(), locks: [] },
      };
    }

    // What the states have been seen with.
    const inSection = new Map<string, Uint32Array>();
    let counted = 0;
    for (let id = 0; id < nodes; id += 1) {
      const section = sections[id] as string;
      const here = reached.view(id);
      counted += sizeOf(here);
      // Once a game is over its stats are left behind: on that page they are not followed.
      if (!ended.at(id) || textsOf.has(section)) {
        const all = inSection.get(section) ?? new Uint32Array(words);
        inSection.set(section, all);
        send(here, null, all);
      }
    }
    matter.forEach((which, section) => {
      each(inSection.get(section) as Uint32Array, (combination) => {
        const values = follow.valuesOf(combination);
        which.forEach((i) => {
          noteSpan(section, stats[i]?.name as string, values[i] as number);
        });
      });
    });

    // Back from the endings: from which states, and with which combinations, one can be reached.
    const moves = moveTo.length;
    const firstInto = new Uint32Array(nodes + 1);
    for (let move = 0; move < moves; move += 1) {
      const to = moveTo.at(move);
      if (to >= 0) {
        firstInto[to + 1] = (firstInto[to + 1] as number) + 1;
      }
    }
    for (let id = 0; id < nodes; id += 1) {
      firstInto[id + 1] = (firstInto[id + 1] as number) + (firstInto[id] as number);
    }
    const into = new Uint32Array(firstInto[nodes] as number);
    const filled = firstInto.slice();
    for (let move = 0; move < moves; move += 1) {
      const to = moveTo.at(move);
      if (to >= 0) {
        into[filled[to] as number] = move;
        filled[to] = (filled[to] as number) + 1;
      }
    }
    const movesInto = (id: number) => into.subarray(firstInto[id], firstInto[id + 1]);

    /** The combinations that take a move, all those seen in the state it starts from. */
    const takers = (move: number): Uint32Array => {
      const cell = moveCell.at(move);
      const found = reached.view(cellNode.at(cell)).slice();
      maskOf(cell)?.forEach((word, i) => {
        found[i] = (found[i] as number) & word;
      });
      return found;
    };

    /** The states that can end with every combination, and with which of them the others can. */
    const sure = new Uint8Array(nodes);
    const partly = new Map<number, Uint32Array>();
    let partlyMade = 0;
    const sureNext: number[] = [];
    const partlyNext: number[] = [];
    const canEnd = (id: number, combinations: Uint32Array | null) => {
      if (sure[id]) {
        return;
      }
      if (combinations) {
        work += words;
        const there = partly.get(id) ?? new Uint32Array(words);
        const all = reached.view(id);
        let fresh = false;
        let short = false;
        for (let i = 0; i < words; i += 1) {
          const before = there[i] as number;
          there[i] = before | (combinations[i] as number);
          fresh ||= there[i] !== before;
          short ||= there[i] !== all[i];
        }
        if (!fresh) {
          return;
        }
        if (short) {
          partlyMade += partly.has(id) ? 0 : 1;
          partly.set(id, there);
          partlyNext.push(id);
          return;
        }
      }
      sure[id] = 1;
      partly.delete(id);
      sureNext.push(id);
    };
    /** With a move that leads to an ending, from some of the combinations it goes to or from all. */
    const endsBy = (move: number, goal: Uint32Array | null) => {
      const cell = moveCell.at(move);
      const id = cellNode.at(cell);
      if (sure[id]) {
        return;
      }
      if (goal === null && maskOf(cell) === null) {
        canEnd(id, null);
      } else {
        const from = takers(move);
        work += words + MOVE_WORK + (goal ? sizeOf(from) : 0);
        canEnd(id, goal ? sentTo(from, tableOf(move), goal) : from);
      }
    };
    // Going back has as much work and room as going on had.
    work = 0;
    for (let id = 0; id < nodes; id += 1) {
      if (ended.at(id)) {
        canEnd(id, null);
      } else if (slots.at(id) >= 0) {
        // What it was stopped before going on with may end.
        canEnd(id, waiting.view(slots.at(id)));
      }
    }
    waiting = new Sets(words);
    // Outcomes not looked at may end, and so may the entries of later chapters not known not to.
    for (let move = 0; move < moves; move += 1) {
      const to = moveTo.at(move);
      if (to < 0) {
        const shutOut = to === LOST ? undefined : doomed.get(outs[-2 - to]?.key as string);
        endsBy(move, shutOut ? shutOut.map((word) => ~word) : null);
      }
    }
    while (sureNext.length + partlyNext.length > 0) {
      if (isOver(nodes + partlyMade)) {
        // Of what has not been gone back from, nothing can be said to have no way to an ending.
        sure.fill(1);
        partly.clear();
        break;
      }
      const certain = sureNext.pop();
      const id = certain ?? (partlyNext.pop() as number);
      const goal = certain === undefined ? partly.get(id) : null;
      if (goal !== undefined) {
        movesInto(id).forEach((move) => endsBy(move, goal));
      }
    }

    /** A way from a start to a state with a combination, which games do go. */
    const trailTo = (goal: number, combination: number): Trail => {
      const at = (id: number, of: number) => id * size + of;
      // Backwards, each time from the state that was found the earliest: among those that lead to a
      // state there is one a step nearer to the start, and mostly that is the way.
      const onward = new Map<number, { to: number; move: number }>();
      const near: { found: number[]; next: number }[] = [];
      const look = (id: number, of: number) => {
        const depth = depths.at(id);
        near[depth] ??= { found: [], next: 0 };
        near[depth].found.push(at(id, of));
      };
      onward.set(at(goal, combination), { to: -1, move: -1 });
      look(goal, combination);
      for (;;) {
        const here = near.find((level) => level && level.next < level.found.length);
        if (!here) {
          throw new Error(`No way was found to a state of "${sections[goal]}"`);
        }
        if (onward.size > limits.example) {
          return { steps: null, memory: '', entry: null };
        }
        const pair = here.found[here.next] as number;
        here.next += 1;
        const id = Math.floor(pair / size);
        const of = pair % size;
        const start = starts.get(id);
        if (start && has(start.combinations, of)) {
          const steps: string[] = [];
          for (let on = onward.get(pair); on && on.move >= 0; on = onward.get(on.to)) {
            steps.push(labels.of(moveBy.at(on.move)));
          }
          const entry = piece > 0 ? { key: start.key, combination: of } : null;
          return { steps, memory: start.memory, entry };
        }
        movesInto(id).forEach((move) => {
          const from = cellNode.at(moveCell.at(move));
          const goesTo = new Uint32Array(words);
          put(goesTo, of);
          each(sentTo(takers(move), tableOf(move), goesTo), (before) => {
            if (!onward.has(at(from, before))) {
              onward.set(at(from, before), { to: pair, move });
              look(from, before);
            }
          });
        });
      }
    };

    const ends = new Set<string>();
    const locks = new Map<string, Lock>();
    const withoutEnd = (id: number, among: Uint32Array) => {
      const can = partly.get(id);
      return among.map((word, i) => word & ~(can?.[i] ?? 0));
    };
    // States are numbered as they were found, so the first of a section is near the start.
    for (let id = 0; id < nodes; id += 1) {
      const sectionId = sections[id] as string;
      if (sure[id] || partly.has(id)) {
        ends.add(sectionId);
      }
      if (!sure[id] && !locks.has(sectionId)) {
        const combination = least(withoutEnd(id, reached.view(id)));
        locks.set(sectionId, { sectionId, trail: trailTo(id, combination) });
      }
    }
    const doomedHere = new Map<string, Uint32Array>();
    starts.forEach(({ key, combinations }, id) => {
      const none = sure[id] ? new Uint32Array(words) : withoutEnd(id, combinations);
      if (!isEmpty(none)) {
        doomedHere.set(key, none);
      }
    });

    for (const trail of wanted) {
      const { key, combination } = trail.entry as NonNullable<Trail['entry']>;
      const goal = new Uint32Array(words);
      put(goal, combination);
      const out = -2 - (outIds.get(key) as number);
      let first: { id: number; combination: number; move: number } | null = null;
      for (let move = 0; move < moves; move += 1) {
        const id = cellNode.at(moveCell.at(move));
        if (moveTo.at(move) === out && (!first || depths.at(id) < depths.at(first.id))) {
          const from = least(sentTo(takers(move), tableOf(move), goal));
          first = from < 0 ? first : { id, combination: from, move };
        }
      }
      // Another chapter may lead there with this combination.
      if (first) {
        const before = trailTo(first.id, first.combination);
        trail.steps = before.steps && [
          ...before.steps,
          labels.of(moveBy.at(first.move)),
          ...(trail.steps ?? []),
        ];
        trail.memory = before.memory;
        trail.entry = before.entry;
      }
    }

    return {
      states: nodes,
      counted,
      entries: starts.size,
      entriesCounted: [...starts.values()].reduce(
        (sum, { combinations }) => sum + sizeOf(combinations),
        0,
      ),
      stopped,
      entered,
      open,
      shut,
      stuck,
      ends,
      read,
      due,
      spans,
      leadsTo: new Set(outIds.keys()),
      leadsInto,
      doomed: doomedHere,
      locks: [...locks.values()],
    };
  };

  /**
   * Explores the chapters in order, each from all its entries. What a later chapter lets a game
   * find may start new games, which may enter the chapters in new states: it is done again, for the
   * chapters with something new, until there is nothing new.
   */
  const walkAll = (): (Walk | null)[] => {
    const walks = Array.from({ length: count }, (): Walk | null => null);
    const walkedWith = walks.map(() => 0);
    const given = (piece: number) => (piece === 0 ? memories.length : (news[piece] as number));
    for (let again = true; again;) {
      again = false;
      for (let piece = 0; piece < count; piece += 1) {
        // Once one had to stop for the work it takes, more to start from would not take it further.
        const { stopped } = walks[piece] ?? {};
        if (given(piece) !== walkedWith[piece] && (!stopped || stopped === 'states')) {
          again = true;
          walks[piece] = walk(piece);
          walkedWith[piece] = given(piece);
        }
      }
    }
    return walks;
  };

  /**
   * Explores them all; then, from the last chapter back, those that lead to an entry with no way to
   * an ending are looked at again knowing it, and so are those where the game that shows a dead end
   * begins.
   */
  const run = (): (Walk | null)[] => {
    const walks = walkAll();
    const doomed = new Map<string, Uint32Array>();
    const trails: Trail[] = [];
    for (let piece = count - 1; piece >= 0; piece -= 1) {
      let found = walks[piece];
      if (!found) {
        continue;
      }
      const { leadsTo } = found;
      const wanted = trails.filter(({ entry }) => entry && leadsTo.has(entry.key));
      if (wanted.length > 0 || [...doomed.keys()].some((key) => leadsTo.has(key))) {
        found = walk(piece, doomed, wanted);
        walks[piece] = found;
      }
      found.doomed.forEach((combinations, key) => doomed.set(key, combinations));
      trails.push(...found.locks.map(({ trail }) => trail));
    }
    return walks;
  };

  /** Goes on only until every text asked about has been seen. */
  const lookForTexts = () => {
    const missing = new Set(texts.keys());
    unread = missing;
    const walks = walkAll().flatMap((walk) => walk ?? []);
    return {
      read: new Set([...texts.keys()].filter((i) => !missing.has(i))),
      states: walks.reduce((sum, walk) => sum + walk.states, 0),
      /** Whether those not seen are shown in no game. */
      complete: crowded.size === 0 && walks.every(({ stopped }) => stopped === null),
    };
  };

  return {
    run,
    lookForTexts,
    crowded,
    mostEntries,
    /** The stats followed by themselves, and how many combinations of their values there are. */
    follows: { stats: stats.map(({ name }) => name), combinations: size },
    /** The states a chapter is entered in, without the stats followed by themselves. */
    entriesOf: (piece: number) => [...(entries[piece]?.keys() ?? [])].map(stateOf),
    /** Of the stats followed by themselves, those that are not always the same as it is entered. */
    variedIn: (piece: number): string[] => {
      const seen = stats.map(() => new Set<number>());
      for (const combinations of entries[piece]?.values() ?? []) {
        each(combinations, (combination) => {
          follow.valuesOf(combination).forEach((value, i) => seen[i]?.add(value));
        });
      }
      return stats.flatMap(({ name }, i) => ((seen[i]?.size ?? 0) > 1 ? [name] : []));
    },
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
