/** Public API of the game engine. Everything else in this package is internal. */
export { readAbout, type About } from './about';
export { carriedIn, chapterOf } from './chapters';
export { createEngine, type ChoiceView, type Engine, type NewGameOptions } from './engine';
export {
  EngineError,
  SaveError,
  StoryFormatError,
  type EngineErrorCode,
  type Issue,
  type SaveErrorCode,
  type StoryFormatErrorCode,
} from './errors';
export { chartOf, type Chart, type ChartArea, type ChartPoint, type ChartWay } from './chart';
export { contrast, MIN_CONTRAST, TEXT_PAIRS } from './colour';
export { inside, type Corner } from './geometry';
export { GENRES, type Genre } from './genres';
export { isLanguageTag } from './language';
export {
  emptyMemory,
  forgetDiscoveries,
  loadMemory,
  MEMORY_VERSION,
  mergeMemory,
  rememberRun,
  resumeGame,
  serializeMemory,
} from './memory';
export { parseLocale, parseStory } from './parse';
export { OWN_WORDS } from './own-words';
export { splitSounds, type Piece, type Sounds } from './sounds';
export { loadSave, SAVE_VERSION, serializeSave } from './save';
export { isEndedSave } from './save-status';
export {
  STORY_FORMAT_VERSION,
  type Audience,
  type Chapter,
  type Check,
  type Choice,
  type ChoiceGroup,
  type CombatSection,
  type Condition,
  type Effect,
  type Locale,
  type MapDefinition,
  type Outcome,
  type Palette,
  type Picture,
  type Section,
  type StatDefinition,
  type Story,
  type Theme,
} from './schema';
export type { Action, AvailableAction, GameMemory, GameState, LastRoll, Passage } from './state';
export { fillPlaceholders, textValues } from './text';
