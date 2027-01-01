/**
 * One book being played: the game in progress, what earlier games found, and their saving. The
 * engine decides what happens; this keeps the result and writes it down after every action.
 */
import {
  emptyMemory,
  EngineError,
  forgetDiscoveries,
  loadMemory,
  loadSave,
  rememberRun,
  resumeGame,
  SaveError,
  serializeMemory,
  serializeSave,
  type Action,
  type EngineErrorCode,
  type GameMemory,
  type GameState,
  type SaveErrorCode,
} from '@bivio/engine';
import type { Book } from '../books/catalogue';
import { chapterEntered } from './chapter';
import { parseSlot, sameName, serializeSlot, slotName } from '../saves/slots';
import { emptyBook, type SavedBook, type SaveStore } from '../saves/store';

/** A saved document that could not be read. */
export interface Problem {
  kind: 'game' | 'memory';
  code: SaveErrorCode;
}

/** A save the reader made, as it is listed. */
export interface SlotView {
  id: string;
  /** The stored document: what is done with a save is done only while it is still this one. */
  text: string;
  name: string | null;
  savedAt: string | null;
  /** The game it holds; null when it cannot be read, and then `problem` says why. */
  state: GameState | null;
  problem: 'damaged' | SaveErrorCode | null;
}

/**
 * How something asked about the saves went: `exists`, the name is taken; `changed`, the save is no
 * longer what was listed; `outdated`, another window has moved the game on.
 */
export type SlotResult = 'done' | 'exists' | 'changed' | 'outdated' | 'invalid' | 'failed';

export interface Snapshot {
  loading: boolean;
  /** Null before the first game, and while the saved one cannot be read. */
  state: GameState | null;
  memory: GameMemory;
  /** The last action of this visit; null after opening the book. */
  step: { before: GameState; after: GameState } | null;
  /**
   * The last action has ended a chapter, and the reader has not gone on yet. It belongs to this
   * visit: the game itself, as it is kept, is already at the beginning of the next.
   */
  paused: boolean;
  /** The game as `step` left it is on the device: not while it is still being written. */
  stepKept: boolean;
  problem: Problem | null;
  /** Why the last action was not taken. */
  refused: EngineErrorCode | null;
  /** The game is not being kept on this device. */
  notSaved: boolean;
  /** Nothing can be read or kept here at all. */
  blocked: boolean;
  /** When the game in progress was last written, ISO 8601. */
  savedAt: string | null;
  /** The saves of this book, the latest first. */
  slots: SlotView[];
  /** A save is being written or loaded: nothing is played meanwhile. */
  busy: boolean;
  /**
   * The stored game has changed since it was read, by another window: nothing more is played
   * until it is read again.
   */
  outdated: boolean;
}

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export class GameController {
  private current: Snapshot;
  private readonly listeners = new Set<() => void>();
  private writing: Promise<void> = Promise.resolve();
  /** False after a failed read: writing could destroy what is there. */
  private mayWrite = true;
  // The stored game is this window's while it is one of these texts: what it last read or wrote,
  // and what it has asked to write and not heard back about. Anything else came from elsewhere.
  private storedGame: string | null = null;
  private readonly writingGames = new Set<string>();
  // An answer of the store may be shown only if it is to the last reading asked for, and nothing
  // has been played since it was asked.
  private readings = 0;
  private moves = 0;

  constructor(
    private readonly book: Book,
    private readonly store: SaveStore,
    private readonly newSeed: () => number,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.current = {
      loading: true,
      state: null,
      memory: emptyMemory(book.id),
      step: null,
      paused: false,
      stepKept: false,
      problem: null,
      refused: null,
      notSaved: false,
      blocked: false,
      savedAt: null,
      slots: [],
      busy: false,
      outdated: false,
    };
  }

  snapshot = (): Snapshot => this.current;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Resolves once everything played so far has been written, or has failed to be. */
  settled(): Promise<void> {
    return this.writing;
  }

  /**
   * Reads the book as it is stored. The game shown can be played on meanwhile: an answer that
   * comes after that, or after the answer to a later reading, is left aside.
   */
  async open(): Promise<void> {
    const reading = (this.readings += 1);
    const moves = this.moves;
    let saved: SavedBook = emptyBook();
    let read = true;
    try {
      await this.writing;
      saved = await this.store.read(this.book.id);
    } catch (error) {
      console.error('The saved game cannot be read', error);
      read = false;
    }
    if (reading !== this.readings || moves !== this.moves) {
      return;
    }
    this.mayWrite = read;
    this.storedGame = saved.game;
    this.update({
      loading: false,
      notSaved: !this.mayWrite,
      blocked: !this.mayWrite,
      savedAt: saved.savedAt,
      slots: this.listed(saved.slots),
      outdated: false,
      step: null,
      paused: false,
      refused: null,
      ...this.load(saved),
    });
  }

  private listed(slots: SavedBook['slots']): SlotView[] {
    const views = Object.entries(slots).map(([id, text]): SlotView => {
      const slot = parseSlot(text);
      const unread = { id, text, name: null, savedAt: null, state: null };
      if (typeof slot === 'string') {
        return { ...unread, problem: slot === 'newer' ? 'newer-save-version' : 'damaged' };
      }
      const { name, savedAt, save } = slot;
      try {
        const state = loadSave(this.book.story, save);
        return { id, text, name, savedAt, state, problem: null };
      } catch (error) {
        if (!(error instanceof SaveError)) {
          throw error;
        }
        return { ...unread, name, savedAt, problem: error.code };
      }
    });
    return views.sort(
      (a, b) => (b.savedAt ?? '').localeCompare(a.savedAt ?? '') || a.id.localeCompare(b.id),
    );
  }

  /** Reads the saves again, as another window may have changed them. */
  async refreshSlots(): Promise<void> {
    if (!this.mayWrite) {
      return;
    }
    await this.writing;
    try {
      const saved = await this.store.read(this.book.id);
      this.update({ slots: this.listed(saved.slots) });
    } catch (error) {
      console.error('The saves cannot be read', error);
    }
  }

  private load({ game, memory }: SavedBook): Pick<Snapshot, 'state' | 'memory' | 'problem'> {
    const { story } = this.book;
    const empty = emptyMemory(story.id);
    const failure = (kind: Problem['kind'], error: unknown, remembered: GameMemory) => {
      if (!(error instanceof SaveError)) {
        throw error;
      }
      return { state: null, memory: remembered, problem: { kind, code: error.code } };
    };

    let remembered: GameMemory;
    try {
      remembered = memory === null ? empty : loadMemory(story, memory);
    } catch (error) {
      return failure('memory', error, empty);
    }
    if (game === null) {
      return { state: null, memory: remembered, problem: null };
    }
    try {
      const state = loadSave(story, game);
      // The game has the memory it started with: what was found since is added to it.
      return { state: resumeGame(state, remembered), memory: remembered, problem: null };
    } catch (error) {
      return failure('game', error, remembered);
    }
  }

  /** A new game, replacing the one in progress. */
  start(): void {
    const { loading, busy, outdated, problem, memory } = this.current;
    if (loading || busy || outdated || problem?.kind === 'memory') {
      return;
    }
    const state = this.book.engine.start({ seed: this.newSeed(), memory });
    this.keep(state, null);
  }

  /** Takes an action on the page the reader is looking at; ignored once that page is gone. */
  act(from: GameState, action: Action): void {
    if (from !== this.current.state || this.current.outdated || this.current.busy) {
      return;
    }
    try {
      const state = this.book.engine.reduce(from, action);
      this.keep(state, { before: from, after: state });
    } catch (error) {
      if (!(error instanceof EngineError)) {
        throw error;
      }
      this.update({ refused: error.code });
    }
  }

  /** From the pause at the end of a chapter to the first page of the next. */
  goOn(): void {
    if (this.current.paused) {
      this.update({ paused: false, step: null });
    }
  }

  /** Gives up a memory that cannot be read, so that the book can be played again. */
  async forgetMemory(): Promise<void> {
    await this.write((stored) =>
      // Another window may have written a good one since: that one is not given up.
      stored.memory !== null && this.readMemory(stored.memory) === null ? { memory: null } : {},
    );
    await this.open();
  }

  /** Keeps the game shown under a name; `replace` is the save of that name the reader gives up. */
  async saveSlot(written: string, replace?: SlotView): Promise<SlotResult> {
    const name = slotName(written);
    const { state } = this.current;
    if (name === null || !state) {
      return 'invalid';
    }
    return this.ask(({ slots, game }) => {
      if (this.isAnothers(game)) {
        return ['outdated'];
      }
      const namesake = this.listed(slots).find(
        (one) => one.name !== null && sameName(one.name, name),
      );
      if (namesake && namesake.text !== replace?.text) {
        return ['exists'];
      }
      const id = namesake?.id ?? newId();
      const savedAt = this.now().toISOString();
      const text = serializeSlot({ name, savedAt, save: serializeSave(state) });
      return ['done', { slots: { [id]: text } }];
    });
  }

  /** Makes a save the game in progress, with all that has been found since it was made. */
  async loadSlot({ id, text }: SlotView): Promise<SlotResult> {
    let loaded: { state: GameState; game: string; savedAt: string } | null = null;
    return this.ask(
      (stored) => {
        if (stored.slots[id] !== text) {
          return ['changed'];
        }
        // A damaged game is replaced by the save the reader has chosen over it.
        if (this.isAnothers(stored.game)) {
          return ['outdated'];
        }
        const [view] = this.listed({ [id]: text });
        const remembered =
          stored.memory === null ? emptyMemory(this.book.id) : this.readMemory(stored.memory);
        if (!view?.state || !remembered) {
          return ['failed'];
        }
        const state = resumeGame(view.state, remembered);
        const game = serializeSave(state);
        const savedAt = this.now().toISOString();
        loaded = { state, game, savedAt };
        return ['done', { game, memory: serializeMemory(state.memory), savedAt }];
      },
      () => {
        if (!loaded) {
          return;
        }
        const { state, game, savedAt } = loaded;
        this.moves += 1;
        this.storedGame = game;
        this.update({
          state,
          memory: state.memory,
          savedAt,
          step: null,
          paused: false,
          problem: null,
          refused: null,
          notSaved: false,
        });
      },
    );
  }

  async renameSlot({ id, text }: SlotView, written: string): Promise<SlotResult> {
    const name = slotName(written);
    if (name === null) {
      return 'invalid';
    }
    return this.ask(({ slots }) => {
      const slot = slots[id] === text ? parseSlot(text) : null;
      if (slot === null) {
        return ['changed'];
      }
      if (typeof slot === 'string') {
        return ['failed'];
      }
      const taken = this.listed(slots).some(
        (one) => one.id !== id && one.name !== null && sameName(one.name, name),
      );
      return taken ? ['exists'] : ['done', { slots: { [id]: serializeSlot({ ...slot, name }) } }];
    });
  }

  async deleteSlot({ id, text }: SlotView): Promise<SlotResult> {
    return this.ask(({ slots }) => {
      if (slots[id] === undefined) {
        return ['done'];
      }
      return slots[id] === text ? ['done', { slots: { [id]: null } }] : ['changed'];
    });
  }

  /**
   * Gives up the endings and secrets found, and the places of the games before this one. Where
   * nothing can be kept, in the page only.
   */
  async forgetDiscoveries(): Promise<SlotResult> {
    const { state } = this.current;
    const work = (remembered: GameMemory) =>
      state ? forgetDiscoveries(remembered, state) : forgetDiscoveries(remembered);
    if (!this.mayWrite) {
      this.update({ step: null, ...work(this.current.memory) });
      return 'done';
    }
    return this.forget(work);
  }

  /**
   * A new game with nothing remembered of the ones before, the one given up included. The two are
   * written in one go: there is either the new game and the emptied memory, or what there was.
   * Where nothing can be kept there is nothing to protect: it is done in the page only.
   */
  async restartFromNothing(): Promise<SlotResult> {
    const { loading, problem } = this.current;
    if (loading || problem?.kind === 'memory') {
      return 'failed';
    }
    const begin = (remembered: GameMemory) => {
      const emptied = forgetDiscoveries(remembered).memory;
      return { emptied, state: this.book.engine.start({ seed: this.newSeed(), memory: emptied }) };
    };
    if (!this.mayWrite) {
      this.keep(begin(this.current.memory).state, null);
      return 'done';
    }
    return this.forget((remembered) => {
      const { emptied, state } = begin(remembered);
      return {
        memory: rememberRun(emptied, state),
        state,
        started: { savedAt: this.now().toISOString(), problem: null, refused: null },
      };
    });
  }

  /**
   * Forgets what is stored of earlier games: `work` says what is left, and the game to write in its
   * place if there is one. It is shown once it has been written.
   */
  private forget(
    work: (remembered: GameMemory) => {
      memory: GameMemory;
      state?: GameState;
      /** For a game that begins here. */
      started?: { savedAt: string; problem: null; refused: null };
    },
  ): Promise<SlotResult> {
    let forgotten: (ReturnType<typeof work> & { game: string | undefined }) | null = null;
    return this.ask(
      (stored) => {
        if (this.isAnothers(stored.game)) {
          return ['outdated'];
        }
        const remembered =
          stored.memory === null ? emptyMemory(this.book.id) : this.readMemory(stored.memory);
        if (!remembered) {
          return ['failed'];
        }
        const result = work(remembered);
        const game = result.state && serializeSave(result.state);
        forgotten = { ...result, game };
        return [
          'done',
          {
            memory: serializeMemory(result.memory),
            ...(game !== undefined && { game }),
            ...(result.started && { savedAt: result.started.savedAt }),
          },
        ];
      },
      () => {
        if (!forgotten) {
          return;
        }
        const { memory, state, game, started } = forgotten;
        this.moves += 1;
        this.storedGame = game ?? this.storedGame;
        this.update({
          memory,
          step: null,
          paused: false,
          ...(state && { state }),
          ...(started && { ...started, notSaved: false }),
        });
      },
    );
  }

  /** The stored game is not one this window has read or written. */
  private isAnothers(game: string | null): boolean {
    return game !== null && game !== this.storedGame && !this.writingGames.has(game);
  }

  /**
   * Does something with what is stored, in one go: `work` says how it went and what to write,
   * `done` follows a successful one. Nothing is played meanwhile.
   */
  private async ask(
    work: (stored: SavedBook) => [SlotResult, Parameters<SaveStore['write']>[1]?],
    done: () => void = () => undefined,
  ): Promise<SlotResult> {
    if (this.current.busy || this.current.outdated || !this.mayWrite) {
      return this.current.outdated ? 'outdated' : 'failed';
    }
    this.update({ busy: true });
    let result: SlotResult = 'failed';
    try {
      // What this window has asked to write is in place before what is stored is looked at.
      await this.writing;
      await this.store.write(this.book.id, (stored) => {
        const [outcome, changes] = work(stored);
        result = outcome;
        return typeof changes === 'function' ? changes(stored) : (changes ?? {});
      });
      if ((result as SlotResult) === 'done') {
        done();
      }
    } catch (error) {
      console.error('The save cannot be written', error);
      result = 'failed';
    }
    await this.refreshSlots();
    this.update({ busy: false, ...((result as SlotResult) === 'outdated' && { outdated: true }) });
    return result;
  }

  private readMemory(text: string): GameMemory | null {
    try {
      return loadMemory(this.book.story, text);
    } catch (error) {
      if (!(error instanceof SaveError)) {
        throw error;
      }
      return null;
    }
  }

  private keep(state: GameState, step: Snapshot['step']): void {
    const memory = rememberRun(this.current.memory, state);
    this.moves += 1;
    const paused =
      step !== null &&
      state.status === 'playing' &&
      chapterEntered(this.book.story, step.before, step.after) !== null;
    this.update({ state, memory, step, paused, stepKept: false, problem: null, refused: null });
    void this.save(state);
  }

  /**
   * Writes the game unless the stored one is another window's. The memory is in any case joined
   * with the stored one, which may hold what another window has found.
   */
  private save(state: GameState): Promise<void> {
    const game = serializeSave(state);
    this.writingGames.add(game);
    let joined: GameMemory | null = null;
    let outdated = false;
    let savedAt = '';
    return this.write(
      (stored) => {
        const found = stored.memory === null ? emptyMemory(this.book.id) : null;
        const remembered = found ?? this.readMemory(stored.memory as string);
        if (remembered === null) {
          // Made unreadable from elsewhere: it is left as it is, and the reader is told.
          outdated = true;
          return {};
        }
        joined = rememberRun(remembered, state);
        const memory = serializeMemory(joined);
        outdated = this.isAnothers(stored.game);
        savedAt = this.now().toISOString();
        return outdated ? { memory } : { game, memory, savedAt };
      },
      (written) => {
        this.writingGames.delete(game);
        if (!written) {
          return;
        }
        if (!outdated) {
          this.storedGame = game;
          // Another step may have been taken since, and be still to write.
          this.update({ savedAt, stepKept: this.writingGames.size === 0 });
        }
        // A later write still to come knows more than this one.
        const memory = this.writingGames.size === 0 ? joined : null;
        this.update({ ...(outdated && { outdated }), ...(memory && { memory }) });
      },
    );
  }

  private write(
    changes: Parameters<SaveStore['write']>[1],
    after: (written: boolean) => void = () => undefined,
  ): Promise<void> {
    if (this.mayWrite) {
      // Asked at once, so that the store has it before anything that reads the book again.
      const written = this.store.write(this.book.id, changes).then(
        () => {
          this.update({ notSaved: false });
          after(true);
        },
        (error: unknown) => {
          console.error('The game cannot be saved', error);
          this.update({ notSaved: true });
          after(false);
        },
      );
      this.writing = Promise.all([this.writing, written]).then(() => undefined);
    }
    return this.writing;
  }

  private update(changes: Partial<Snapshot>): void {
    this.current = { ...this.current, ...changes };
    this.listeners.forEach((listener) => listener());
  }
}
