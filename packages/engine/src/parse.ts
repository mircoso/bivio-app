/** Entry points for untrusted story and locale documents. */
import type { z } from 'zod';
import { StoryFormatError, type Issue } from './errors';
import { findReferenceIssues } from './references';
import { localeSchema, STORY_FORMAT_VERSION, storySchema, type Locale, type Story } from './schema';

export function toIssues(error: z.ZodError): Issue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join('.'),
    message: issue.message,
  }));
}

/** The format version of a document, when it declares one this engine does not know. */
export function unsupportedVersion(data: unknown): number | null {
  const version = (data as { formatVersion?: unknown } | null)?.formatVersion;
  return typeof version === 'number' && version !== STORY_FORMAT_VERSION ? version : null;
}

/** Reads the parsed content of a `story.json` file. */
export function parseStory(data: unknown): Story {
  const version = unsupportedVersion(data);
  if (version !== null) {
    throw new StoryFormatError(
      'unsupported-format-version',
      `Story format version ${version} is not supported (expected ${STORY_FORMAT_VERSION})`,
    );
  }

  const result = storySchema.safeParse(data);
  if (!result.success) {
    throw new StoryFormatError('invalid-story', 'Invalid story', toIssues(result.error));
  }

  const issues = findReferenceIssues(result.data).map(({ path, message }) => ({ path, message }));
  if (issues.length > 0) {
    throw new StoryFormatError('invalid-story', 'Invalid story', issues);
  }
  return result.data;
}

/** Reads the parsed content of a `locales/<language>.json` file. */
export function parseLocale(data: unknown): Locale {
  const result = localeSchema.safeParse(data);
  if (!result.success) {
    throw new StoryFormatError('invalid-locale', 'Invalid locale', toIssues(result.error));
  }
  return result.data;
}
