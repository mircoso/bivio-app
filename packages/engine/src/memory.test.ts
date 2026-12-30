import { describe, expect, it } from 'vitest';
import { StoryFormatError } from './errors';
import { emptyMemory, loadMemory, mergeMemory, rememberRun, serializeMemory } from './memory';
import { parseStory } from './parse';
import { loadSave, serializeSave } from './save';
import type { GameMemory } from './state';
import { engineFor, pick } from './testing/engine';
import { choice, choices, ending, rawStory } from './testing/story';

const sections = {
  start: choices([choice('win', 'won'), choice('lose', 'lost'), choice('stay', 'hall')]),
  hall: choices([choice('back', 'start')]),
  won: ending('victory'),
  lost: ending('defeat'),
};
const engine = engineFor(sections);
const story = engine.story;

const memory = (extra: Partial<GameMemory> = {}): GameMemory => ({
  ...emptyMemory('sample'),
  ...extra,
});

describe('sections remembered across runs', () => {
  it('are those of this run and of the earlier ones, each once', () => {
    const first = engine.replay({ seed: 1 }, [pick('stay'), pick('back'), pick('stay')]);

    expect(first.memory.visited).toEqual(['start', 'hall']);
    const second = engine.replay({ seed: 2, memory: first.memory }, [pick('win')]);
    expect(second.memory.visited).toEqual(['start', 'hall', 'won']);
    expect(second.visited).toEqual(['start', 'won']);
  });
});

describe('the last ending reached', () => {
  const run = (choiceId: string, from?: GameMemory) =>
    engine.replay({ seed: 1, ...(from && { memory: from }) }, [pick(choiceId)]).memory;

  it('is the last of the list, also when it had been reached before', () => {
    const afterBoth = run('lose', run('win'));

    expect(afterBoth.endings).toEqual(['victory', 'defeat']);
    expect(run('win', afterBoth).endings).toEqual(['defeat', 'victory']);
  });

  it('can be asked for by a condition', () => {
    const after = engineFor({
      ...sections,
      start: choices([
        choice('wreck', 'hall', { when: { type: 'lastEnding', ending: 'defeat' } }),
        choice('win', 'won'),
      ]),
    });
    const open = (endings: string[]) =>
      after.choices(after.start({ seed: 1, memory: memory({ endings }) }))[0]?.available;

    expect(open(['victory', 'defeat'])).toBe(true);
    expect(open(['defeat', 'victory'])).toBe(false);
    expect(open([])).toBe(false);
  });

  it('must name an ending of the story', () => {
    const when = { type: 'lastEnding', ending: 'flight' };
    const broken = rawStory({
      start: choices([choice('go', 'won', { when })]),
      won: ending('victory'),
    });

    expect(() => parseStory(broken)).toThrow(StoryFormatError);
  });
});

describe('merging memories', () => {
  const older = memory({ endings: ['victory', 'defeat'], secrets: [], visited: ['start', 'won'] });
  const newer = memory({ endings: ['victory'], secrets: ['map'], visited: ['hall', 'start'] });

  it('keeps everything once, with the endings of the newer record last', () => {
    expect(mergeMemory(older, newer)).toEqual(
      memory({
        endings: ['defeat', 'victory'],
        secrets: ['map'],
        visited: ['start', 'won', 'hall'],
      }),
    );
  });

  it('records a finished game as the latest ending, however old its copy of the memory', () => {
    const state = engine.replay({ seed: 1, memory: memory({ endings: ['defeat'] }) }, [
      pick('win'),
    ]);
    const stored = memory({ endings: ['victory', 'defeat'] });

    expect(rememberRun(stored, state).endings).toEqual(['defeat', 'victory']);
  });

  it('does not reorder the stored endings for a game still in play', () => {
    const state = engine.replay({ seed: 1, memory: memory({ endings: ['victory'] }) }, [
      pick('stay'),
    ]);
    const stored = memory({ endings: ['victory', 'defeat'] });

    expect(rememberRun(stored, state)).toMatchObject({
      endings: ['victory', 'defeat'],
      visited: ['start', 'hall'],
    });
  });
});

describe('repeated names in a tampered memory', () => {
  const tampered = memory({
    endings: ['victory', 'defeat', 'victory'],
    secrets: ['map', 'map'],
    visited: ['start', 'start'],
  });
  const clean = memory({ endings: ['defeat', 'victory'], secrets: ['map'], visited: ['start'] });

  it('are removed when the memory is loaded', () => {
    expect(loadMemory(story, serializeMemory(tampered))).toEqual(clean);
  });

  it('are removed when a save is loaded', () => {
    const state = { ...engine.start({ seed: 1 }), memory: tampered };

    expect(loadSave(story, serializeSave(state)).memory).toEqual(clean);
  });

  it('do not count twice towards the endings reached', () => {
    const counting = engineFor({
      ...sections,
      start: choices([
        choice('both', 'hall', { when: { type: 'endingsReached', atLeast: 2 } }),
        choice('win', 'won'),
      ]),
    });
    const state = counting.start({
      seed: 1,
      memory: memory({ endings: ['victory', 'victory'] }),
    });

    expect(counting.choices(state)[0]?.available).toBe(false);
    expect(state.memory.endings).toEqual(['victory']);
  });
});

describe('what the stored memory keeps', () => {
  it('includes the sections seen only in other games', () => {
    // The game carries an older copy of the memory, taken before `hall` was stored.
    const state = engine.replay({ seed: 1 }, [pick('win')]);
    const stored = memory({ visited: ['hall', 'lost'] });

    expect(rememberRun(stored, state).visited).toEqual(['hall', 'lost', 'start', 'won']);
  });
});
