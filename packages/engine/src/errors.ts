/** Typed errors raised by the engine. Callers branch on `code`; messages are for developers. */

export interface Issue {
  /** Dotted path of the offending value, empty for the document itself. */
  path: string;
  message: string;
}

abstract class CodedError<Code extends string> extends Error {
  readonly code: Code;
  readonly issues: Issue[];

  constructor(code: Code, message: string, issues: Issue[] = []) {
    const details = issues.map((issue) => `\n  ${issue.path}: ${issue.message}`).join('');
    super(message + details);
    this.code = code;
    this.issues = issues;
  }
}

export type StoryFormatErrorCode =
  'invalid-story' | 'unsupported-format-version' | 'invalid-locale';

export class StoryFormatError extends CodedError<StoryFormatErrorCode> {
  override readonly name = 'StoryFormatError';
}

export type EngineErrorCode =
  | 'invalid-seed'
  | 'memory-story-mismatch'
  | 'story-mismatch'
  | 'game-over'
  | 'action-not-allowed'
  | 'unknown-choice'
  | 'choice-locked'
  | 'invalid-answer';

/** A request the rules do not allow. The state it was made against is unchanged. */
export class EngineError extends CodedError<EngineErrorCode> {
  override readonly name = 'EngineError';
}

export type SaveErrorCode =
  | 'invalid-save'
  | 'newer-save-version'
  | 'unsupported-save-version'
  | 'other-story'
  | 'incompatible-save';

export class SaveError extends CodedError<SaveErrorCode> {
  override readonly name = 'SaveError';
}
