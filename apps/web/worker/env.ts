/** What the worker is given, as little of it as it uses. */

export interface Statement {
  bind: (...values: unknown[]) => Statement;
  all: <Row>() => Promise<{ results: Row[] }>;
  first: <Row>() => Promise<Row | null>;
  run: () => Promise<{ meta: { changes: number } }>;
}

/** The part of a D1 database that is used. */
export interface Database {
  prepare: (query: string) => Statement;
}

export interface Env {
  DB: Database;
  /** The built app. */
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  /** How many submissions one source may make in ten minutes; by default 5, and 0 pauses them. */
  SUBMISSIONS_PER_SOURCE?: string;
  /** "yes" pauses all submissions; "no", empty or absent does not. Reading goes on. */
  SUBMISSIONS_PAUSED?: string;
  /** How many times one source may read in ten minutes; by default 200. */
  READS_PER_SOURCE?: string;
  /** For how long the averages are kept by an instance; by default 60. */
  RATINGS_CACHE_SECONDS?: string;
  /** Names to keep aside besides the author's, separated by commas. */
  RESERVED_NAMES?: string;
  /** The key of the moderation page, a secret: without it there is no such page. */
  MODERATION_KEY?: string;
  /**
   * What the codes asked for with the key are made from, in base32: a secret too, and without it
   * there is no such page either.
   */
  MODERATION_TOTP?: string;
  /** The name of the official site: the moderation page is there, and sent to from `workers.dev`. */
  OFFICIAL_HOST?: string;
}
