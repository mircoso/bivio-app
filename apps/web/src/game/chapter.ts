/** Where a game is among the chapters of its book. */
import { chapterOf, type Chapter, type GameState, type Story } from '@bivio/engine';

/**
 * The chapter the page opens, whose title stands over it: until the reader has gone on from there,
 * so that it is not said again when they pass by.
 */
export function chapterOpenedAt(story: Story, state: GameState): Chapter | null {
  const chapter = chapterOf(story, state.sectionId);
  return chapter?.start === state.sectionId &&
    !state.passages.some(([from]) => from === state.sectionId)
    ? chapter
    : null;
}

/** The chapter a step has brought the reader to, if it is not the one they were in. */
export function chapterEntered(story: Story, before: GameState, after: GameState): Chapter | null {
  const chapter = chapterOf(story, after.sectionId);
  return chapter?.id === chapterOf(story, before.sectionId)?.id ? null : chapter;
}
