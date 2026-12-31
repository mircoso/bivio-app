/**
 * What a book says of itself to whoever chooses it, read from a source that may be newer than this
 * engine: what it does not know is left out rather than refused.
 */
import { GENRES } from './genres';
import { storySchema, type Story } from './schema';

export type About = Partial<
  Pick<
    Story,
    | 'genres'
    | 'audience'
    | 'layout'
    | 'letters'
    | 'sounds'
    | 'readingMinutes'
    | 'order'
    | 'published'
  >
>;

export function readAbout(data: unknown): About {
  const source = (data ?? {}) as Record<string, unknown>;
  const known = Array.isArray(source.genres)
    ? source.genres.filter((genre) => GENRES.includes(genre as (typeof GENRES)[number]))
    : [];
  const fields: Record<string, unknown> = {
    ...source,
    genres: known.length > 0 ? known : undefined,
  };
  const keys = [
    'genres',
    'audience',
    'layout',
    'letters',
    'sounds',
    'readingMinutes',
    'order',
    'published',
  ] as const;
  return Object.fromEntries(
    keys.flatMap((key) => {
      const read = storySchema.shape[key].safeParse(fields[key]);
      return read.success && read.data !== undefined ? [[key, read.data]] : [];
    }),
  );
}
