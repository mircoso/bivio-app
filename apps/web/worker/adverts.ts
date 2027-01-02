/**
 * The switch of the adverts of Google, for putting them out at once without publishing the app again.
 * The app only reads it; it is turned from the command line (`scripts/adverts.ts`), with the author's
 * own login: no address of this server writes it.
 */
import type { Env } from './env';

export interface AdvertsRow {
  state: string;
  changed_at: string;
}

export const ADVERTS_SQL = 'SELECT state, changed_at FROM adverts WHERE id = 1';

/** The statement that turns it, which gives how it is then. */
export const turnSql = (state: 'on' | 'off') =>
  `INSERT INTO adverts (id, state, changed_at)
   VALUES (1, '${state}', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
   ON CONFLICT (id) DO UPDATE SET state = excluded.state, changed_at = excluded.changed_at
   RETURNING state, changed_at`;

/** Whatever is not plainly "on" is off. */
export const advertsNow = async (env: Env): Promise<'on' | 'off'> =>
  (await env.DB.prepare(ADVERTS_SQL).first<AdvertsRow>())?.state === 'on' ? 'on' : 'off';
