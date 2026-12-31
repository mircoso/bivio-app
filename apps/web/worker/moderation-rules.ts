/**
 * What moderating does to the database, for the page (`moderation.ts`) and for the command
 * (`scripts/moderate.ts`) alike. It imports only types, so that Node can run it as it is.
 *
 * `?1` stands for the ids, as a list in JSON.
 */
import type { Action } from '../src/opinions/moderation';

/** A row of the lists below. */
export interface Listed {
  id: number;
  kind: 'review' | 'post' | 'reply';
  book_id: string;
  parent_id: number | null;
  stars: number | null;
  text: string;
  name: string;
  language: string;
  spoiler: number;
  created_at: string;
  parent_name: string | null;
  parent_text: string | null;
  parent_status: string | null;
}

/** How many contributions are listed at once; one more is asked for, to know whether there are. */
export const LISTED = 100;

const LIST = `SELECT o.id, o.kind, o.book_id, o.parent_id, o.stars, o.text, o.name, o.language,
    o.spoiler, o.created_at,
    p.name AS parent_name, p.text AS parent_text, p.status AS parent_status
  FROM opinions o LEFT JOIN opinions p ON p.id = o.parent_id`;

/** What waits to be read, the oldest first. */
export const WAITING_SQL = `${LIST} WHERE o.status = 'pending' ORDER BY o.id LIMIT ${LISTED + 1}`;
/** What has been published, the newest first. */
export const PUBLISHED_SQL = `${LIST} WHERE o.status = 'approved' ORDER BY o.id DESC LIMIT ${LISTED + 1}`;

const NAMED = 'id IN (SELECT value FROM json_each(?1))';

/** What each action changes, of which contributions, and from which state. */
const CHANGES: Record<Action, { set: string; which: string; from: string }> = {
  approve: {
    set: "status = 'approved'",
    which: NAMED,
    // A reply to a post that is not shown would never appear.
    from: "status = 'pending' AND (parent_id IS NULL OR parent_id IN (SELECT id FROM opinions WHERE status = 'approved'))",
  },
  reject: {
    set: "status = 'rejected', text = '', name = ''",
    which: NAMED,
    from: "status = 'pending'",
  },
  remove: {
    set: "status = 'removed', text = '', name = ''",
    // What hangs from a post goes with it when it is taken down.
    which: `(${NAMED} OR parent_id IN (SELECT value FROM json_each(?1)))`,
    from: "status IN ('pending', 'approved')",
  },
  spoiler: {
    set: 'spoiler = 1',
    which: NAMED,
    from: "status IN ('pending', 'approved')",
  },
};

/** The statement of an action, which gives the ids it has changed. */
export function changeSql(action: Action, { off = false }: { off?: boolean } = {}): string {
  const { set, which, from } = CHANGES[action];
  return `UPDATE opinions SET ${off ? 'spoiler = 0' : set} WHERE ${which} AND ${from} RETURNING id`;
}

/** Refuses all that waits, when it has been flooded. */
export const REJECT_ALL_SQL = `UPDATE opinions SET ${CHANGES.reject.set} WHERE ${CHANGES.reject.from} RETURNING id`;
