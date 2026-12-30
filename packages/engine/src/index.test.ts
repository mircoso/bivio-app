import { describe, expect, it } from 'vitest';
import * as engine from './index';
import { choice, choices, ending, rawStory } from './testing/story';

describe('the public entry point', () => {
  it('is enough to load a book, play it, save it and remember what was found', () => {
    const story = engine.parseStory(
      rawStory({ start: choices([choice('go', 'end')]), end: ending('victory') }),
    );
    const texts = engine.parseLocale({ 'section.text': 'Ciao {player_name}' });
    const game = engine.createEngine(story);

    const state = game.replay({ seed: 1 }, [{ type: 'choose', choice: 'go' }]);
    const loaded = engine.loadSave(story, engine.serializeSave(state));
    const memory = engine.mergeMemory(engine.emptyMemory(story.id), loaded.memory);

    expect(engine.loadMemory(story, engine.serializeMemory(memory)).endings).toEqual(['victory']);
    expect(engine.fillPlaceholders(texts['section.text'] ?? '', { player_name: 'Ada' })).toBe(
      'Ciao Ada',
    );
  });

  it('exposes the typed errors and the format versions', () => {
    expect(() => engine.parseStory({})).toThrow(engine.StoryFormatError);
    expect(() => engine.loadSave({} as engine.Story, 'x')).toThrow(engine.SaveError);
    expect([
      engine.STORY_FORMAT_VERSION,
      engine.SAVE_VERSION,
      engine.MEMORY_VERSION,
      typeof engine.EngineError,
    ]).toEqual([1, 2, 2, 'function']);
  });
});
