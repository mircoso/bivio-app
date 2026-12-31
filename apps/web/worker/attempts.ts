/**
 * How many times signing in may fail. The limiter of the submissions counts in the memory of one
 * instance of the worker: there are as many as Cloudflare likes, and each starts from nothing, so
 * by itself it would let whoever reaches many of them try many times more. The count is therefore
 * kept in the database, which is one for all; the limiter only stands before it, so that a flood
 * from one source does not reach the database at every turn.
 */
import type { Env } from './env';
import { createLimiter, WINDOW_MS } from './limiter';
import { sourceDigest, type Secrets } from './session';
import { sourcesOf } from './source';

/** Failures of one source in ten minutes. */
const PER_SOURCE = 5;
/**
 * Failures of all the sources together in ten minutes. They bound the guesses, and let anyone keep
 * the author from signing in: ten IPv4 addresses use them up, or five /56 of IPv6, which are inside
 * the /48 that one line or one free tunnel may have, with fifty requests every ten minutes. A session
 * already open goes on, and so does the command.
 */
const TOGETHER = 50;
/** Turns of one source for one instance, those that sign in too. */
const TURNS = 20;

export interface Attempt {
  /** The key and the code were right: it is not counted. */
  forgiven: () => Promise<void>;
}

export function createAttempts(now: () => number) {
  const limited = createLimiter(now);

  return {
    /** Whether the sender has asked too many times of this instance alone. */
    async flooding(request: Request): Promise<boolean> {
      return (await limited(sourcesOf(request.headers.get('cf-connecting-ip')), TURNS)) > 0;
    },

    /**
     * Counts an attempt before what was sent is looked at, in one statement, so that of many at once no
     * more go through than may. Null when there are none left.
     */
    async take(env: Env, secrets: Secrets, request: Request): Promise<Attempt | null> {
      const [source, wider] = await Promise.all(
        sourcesOf(request.headers.get('cf-connecting-ip')).map(async (one) => ({
          digest: await sourceDigest(secrets, one.key),
          max: PER_SOURCE * one.share,
        })),
      );
      const time = now();
      const since = time - WINDOW_MS;
      await env.DB.prepare('DELETE FROM moderation_attempts WHERE at <= ?').bind(since).run();
      const taken = await env.DB.prepare(
        `INSERT INTO moderation_attempts (source, wider, at)
         SELECT ?1, ?2, ?3
         WHERE (SELECT COUNT(*) FROM moderation_attempts WHERE at > ?4) < ?5
           AND (SELECT COUNT(*) FROM moderation_attempts WHERE at > ?4 AND source = ?1) < ?6
           AND (SELECT COUNT(*) FROM moderation_attempts WHERE at > ?4 AND wider = ?2) < ?7
         RETURNING id`,
      )
        .bind(
          source?.digest,
          wider?.digest ?? null,
          time,
          since,
          TOGETHER,
          source?.max,
          // Nothing is counted under no wider network.
          wider?.max ?? 1,
        )
        .first<{ id: number }>();
      return (
        taken && {
          forgiven: async () => {
            await env.DB.prepare('DELETE FROM moderation_attempts WHERE id = ?')
              .bind(taken.id)
              .run();
          },
        }
      );
    },
  };
}
