/** Brings a versioned document to the current version, or refuses it. */
import { SaveError } from './errors';

/** Turns a document of one version into the next one. The version field is updated for it. */
export type Migration = (document: Record<string, unknown>) => Record<string, unknown>;

export interface MigrationPlan {
  versionKey: string;
  currentVersion: number;
  /** Keyed by the version each step starts from. */
  migrations: Readonly<Record<number, Migration>>;
}

/** A step may assume the shape of its version: what it cannot read is an invalid save. */
function upgrade(
  step: Migration,
  document: Record<string, unknown>,
  from: number,
): Record<string, unknown> {
  try {
    return step(document);
  } catch (error) {
    if (error instanceof SaveError) {
      throw error;
    }
    const reason = error instanceof Error ? error.message : String(error);
    throw new SaveError('invalid-save', `Version ${from} data cannot be upgraded: ${reason}`);
  }
}

export function migrateDocument(
  document: unknown,
  { versionKey, currentVersion, migrations }: MigrationPlan,
): Record<string, unknown> {
  if (typeof document !== 'object' || document === null || Array.isArray(document)) {
    throw new SaveError('invalid-save', 'Saved data is not an object');
  }
  let current = document as Record<string, unknown>;
  const version = current[versionKey];
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    throw new SaveError('invalid-save', `Saved data has no ${versionKey}`);
  }
  if (version > currentVersion) {
    throw new SaveError(
      'newer-save-version',
      `Saved with version ${version}; this application reads up to ${currentVersion}`,
    );
  }
  for (let from = version; from < currentVersion; from += 1) {
    const step = migrations[from];
    if (!step) {
      throw new SaveError('unsupported-save-version', `Version ${from} cannot be upgraded`);
    }
    current = { ...upgrade(step, current, from), [versionKey]: from + 1 };
  }
  return current;
}

/** Parses the text, migrates it and returns the document at the current version. */
export function readDocument(text: string, plan: MigrationPlan): Record<string, unknown> {
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    throw new SaveError('invalid-save', 'Saved data is not valid JSON');
  }
  return migrateDocument(document, plan);
}
