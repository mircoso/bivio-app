import { createEngine, type Engine } from '../engine';
import { parseStory } from '../parse';
import type { Action } from '../state';
import { rawStory } from './story';

export function engineFor(
  sections: Record<string, unknown>,
  overrides: Record<string, unknown> = {},
): Engine {
  return createEngine(parseStory(rawStory(sections, overrides)));
}

export const pick = (choice: string): Action => ({ type: 'choose', choice });
