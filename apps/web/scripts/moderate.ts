/**
 * The moderation of the opinions, from the command line, with the author's own Cloudflare login. The
 * moderation page does the same with the same statements (`worker/moderation-rules.ts`).
 *
 *   node apps/web/scripts/moderate.ts <command> [id …] [--remote]
 *
 * It works on the local test database unless `--remote` is given, and says each time which one it was.
 * It runs `wrangler d1 execute`; the only values put into a query are the ids, read as positive whole
 * numbers.
 */
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { visible, type Action } from '../src/opinions/moderation.ts';
import {
  changeSql,
  LISTED,
  REJECT_ALL_SQL,
  WAITING_SQL,
  type Listed,
} from '../worker/moderation-rules.ts';
import { nameNotes } from '../worker/names.ts';
import { stopIfHeld, tell } from './which-database.ts';
import { wrangler } from './wrangler.ts';

const USAGE = `Usage: node apps/web/scripts/moderate.ts <command> [id ...] [--remote]

  pending               list what waits to be read, the oldest first
  approve <id ...>      publish what waits
  reject  <id ...>      refuse what waits, erasing its text and name
  reject  --all         refuse all that waits, when it has been flooded
  remove  <id ...>      take down what is published or waiting, erasing its text and name; with a
                        post, its replies
  spoiler <id ...>      mark as giving the story away (--off takes the mark back)

It works on the local test database; --remote works on the live site (wrangler login first). With npm,
two dashes go before what it is given: npm run opinions:remove -- 12 --remote`;

type Order = 'pending' | Action;

export interface Asked {
  command: Order;
  ids: number[];
  remote: boolean;
  off: boolean;
  /** All that waits, instead of ids. */
  all?: true;
  /** Where the local database is, when not where `wrangler dev` keeps it. */
  state?: string;
}

/** Null when it cannot be understood: nothing is then done. */
export function readArguments(args: readonly string[]): Asked | null {
  const [command, ...rest] = args;
  const words: string[] = [];
  const asked = { remote: false, off: false, local: false, all: false };
  let state: string | undefined;
  for (let index = 0; index < rest.length; index += 1) {
    const word = rest[index] as string;
    if (word === '--remote' || word === '--local' || word === '--off' || word === '--all') {
      asked[word.slice(2) as keyof typeof asked] = true;
    } else if (word === '--persist-to') {
      state = rest[(index += 1)];
      if (state === undefined) {
        return null;
      }
    } else {
      words.push(word);
    }
  }
  const known = ['pending', 'approve', 'reject', 'remove', 'spoiler'].includes(command ?? '');
  const ids = words.map((word) => (/^[1-9]\d{0,14}$/.test(word) ? Number(word) : 0));
  if (
    !known ||
    ids.includes(0) ||
    // Ids are named for every command but the listing, and for what takes all that waits.
    (command === 'pending' || asked.all) !== (ids.length === 0) ||
    (asked.all && command !== 'reject') ||
    (asked.off && command !== 'spoiler') ||
    (asked.remote && (asked.local || state !== undefined))
  ) {
    return null;
  }
  return {
    command: command as Order,
    ids,
    remote: asked.remote,
    off: asked.off,
    ...(asked.all && { all: true }),
    ...(state !== undefined && { state }),
  };
}

const app = fileURLToPath(new URL('..', import.meta.url));

/** Runs `wrangler d1 …` on the database of the app, and gives what it wrote. */
export async function d1(
  subcommand: readonly string[],
  { remote, state }: Pick<Asked, 'remote' | 'state'>,
  options: readonly string[] = [],
): Promise<string> {
  return wrangler([
    'd1',
    ...subcommand,
    'bivio',
    '--config',
    join(app, 'wrangler.jsonc'),
    remote ? '--remote' : '--local',
    ...(state === undefined ? [] : ['--persist-to', state]),
    ...options,
  ]);
}

async function query<Row>(asked: Asked, sql: string): Promise<Row[]> {
  const output = await d1(['execute'], asked, ['--command', sql, '--json', '--yes']);
  const [result] = JSON.parse(output.slice(output.indexOf('['))) as { results: Row[] }[];
  return result?.results ?? [];
}

function described(one: Listed): string {
  const head = [
    `#${one.id}`,
    one.kind,
    one.book_id,
    ...(one.stars === null ? [] : [`${one.stars}/5`]),
    one.language,
    one.created_at.slice(0, 16).replace('T', ' '),
    ...(one.parent_id === null ? [] : [`(reply to #${one.parent_id})`]),
    ...(one.spoiler === 1 ? ['[spoiler]'] : []),
  ];
  const [first, ...more] = visible(one.text).split('\n');
  // Above the name, where nothing a reader wrote can come before it.
  const notes = nameNotes(one.name, process.env.RESERVED_NAMES);
  return [
    head.join('  '),
    ...(notes.length > 0 ? [`  ! ${notes.join(' · ')}`] : []),
    `  ${visible(one.name).replaceAll('\n', ' ')}: ${first}`,
    ...more.map((line) => `    ${line}`),
  ].join('\n');
}

/** How each action says what it has done, and why something was left as it was. */
const SAYS = {
  approve: {
    done: 'Approved',
    left: 'no such contribution waiting, or its post is not shown',
  },
  reject: { done: 'Rejected and erased', left: 'no such contribution waiting' },
  remove: { done: 'Removed and erased', left: 'no such contribution' },
  spoiler: { done: 'Marked as a spoiler', left: 'no such contribution' },
} as const;

const listed = (ids: readonly number[]) => ids.map((id) => `#${id}`).join(', ');

async function moderate(asked: Asked): Promise<string> {
  if (asked.command === 'pending') {
    const waiting = (await query<Listed>(asked, WAITING_SQL)).slice(0, LISTED);
    return waiting.length === 0
      ? 'Nothing is waiting.'
      : `${waiting.map(described).join('\n\n')}\n\n${waiting.length} waiting.`;
  }
  // The command line of wrangler takes no values apart: the ids are whole numbers, and only that.
  const sql = asked.all
    ? REJECT_ALL_SQL
    : changeSql(asked.command, asked).replaceAll('?1', `'${JSON.stringify(asked.ids)}'`);
  const changed = (await query<{ id: number }>(asked, sql))
    .map(({ id }) => id)
    .sort((one, other) => one - other);
  const says = SAYS[asked.command];
  const done = asked.off ? 'No longer a spoiler' : says.done;
  if (asked.all) {
    return changed.length === 0
      ? 'Nothing is waiting.'
      : `${done}: ${changed.length} contribution${changed.length === 1 ? '' : 's'}.`;
  }
  const left = asked.ids.filter((id) => !changed.includes(id));
  return [
    ...(changed.length > 0 ? [`${done}: ${listed(changed)}.`] : []),
    ...(left.length > 0 ? [`Not changed (${says.left}): ${listed(left)}.`] : []),
  ].join('\n');
}

/** The options of a command: of another's, kept by npm or set in its configuration, nothing is made. */
const optionsOf = (command: string, ids: readonly string[]) => [
  'remote',
  ...(command === 'spoiler' ? ['off'] : []),
  ...(command === 'reject' && !ids.some((word) => /^\d/.test(word)) ? ['all'] : []),
];

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command = '', ...rest] = process.argv.slice(2);
  // First: without what npm has kept it may not be understood, or be understood for something else.
  stopIfHeld(`opinions:${command}`, rest, optionsOf(command, rest));
  const asked = readArguments([command, ...rest]);
  if (!asked) {
    console.error(USAGE);
    process.exit(2);
  }
  void tell(
    {
      script: `opinions:${command}`,
      args: rest,
      remote: asked.remote,
      reads: command === 'pending',
      ...(asked.ids.length > 0 && {
        note: 'The ids of the live site are its own: the same one may be of something else there.',
      }),
    },
    moderate(asked),
  );
}
