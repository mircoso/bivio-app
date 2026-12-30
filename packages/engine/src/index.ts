/** Public API of the game engine. Everything else in this package is internal. */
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
export { contrast, MIN_CONTRAST, TEXT_PAIRS } from './colour';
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
export { loadSave, SAVE_VERSION, serializeSave } from './save';
export {
  STORY_FORMAT_VERSION,
  type Check,
  type Choice,
  type ChoiceGroup,
  type CombatSection,
  type Condition,
  type Effect,
  type Locale,
  type Outcome,
  type Palette,
  type Picture,
  type Section,
  type StatDefinition,
  type Story,
  type Theme,
} from './schema';
export type { Action, AvailableAction, GameMemory, GameState, LastRoll, Passage } from './state';
export { fillPlaceholders } from './text';
