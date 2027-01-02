// @vitest-environment node
/** The moderation from the command line, run for real on a local database. */
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { d1, readArguments } from '../../scripts/moderate';

const run = promisify(execFile);
const script = fileURLToPath(new URL('../../scripts/moderate.ts', import.meta.url));

let state: string;
beforeAll(async () => {
  state = await mkdtemp(join(tmpdir(), 'bivio-moderate-'));
  await d1(['migrations', 'apply'], { remote: false, state });
}, 120_000);
afterAll(() => rm(state, { recursive: true, force: true, maxRetries: 5 }));

const sql = (command: string) =>
  d1(['execute'], { remote: false, state }, ['--command', command, '--json']).then(
    (output) =>
      (JSON.parse(output.slice(output.indexOf('['))) as { results: unknown[] }[])[0]?.results,
  );

const started = (args: string[], env = {}) =>
  run(process.execPath, [script, ...args, '--persist-to', state], {
    env: {
      ...process.env,
      npm_config_remote: '',
      npm_config_offline: '',
      npm_config_all: '',
      ...env,
    },
  });
const moderate = async (...args: string[]) => (await started(args)).stdout;

const all = () => sql('SELECT id, status, text, name, spoiler FROM opinions ORDER BY id');

describe('what is asked of the script', () => {
  it('is for the local database, unless the remote one is named', () => {
    expect(readArguments(['approve', '3'])).toEqual({
      command: 'approve',
      ids: [3],
      remote: false,
      off: false,
    });
    expect(readArguments(['approve', '3', '4', '--remote'])).toMatchObject({
      ids: [3, 4],
      remote: true,
    });
    expect(readArguments(['pending', '--local'])).toMatchObject({ remote: false });
    expect(readArguments(['reject', '--all', '--remote'])).toMatchObject({
      command: 'reject',
      ids: [],
      all: true,
      remote: true,
    });
  });

  it.each([
    [[]],
    [['publish', '1']],
    [['approve']],
    [['approve', '1; DROP TABLE opinions']],
    [['approve', '0']],
    [['approve', '-1']],
    [['approve', '1.5']],
    [['approve', '1', '--prod']],
    [['pending', '1']],
    [['approve', '1', '--off']],
    [['approve', '1', '--local', '--remote']],
    [['pending', '--persist-to']],
    [['approve', '--all']],
    [['remove', '--all']],
    [['reject', '--all', '3']],
  ])('is nothing when it is %j', (args) => {
    expect(readArguments(args)).toBeNull();
  });
});

describe('moderating', () => {
  beforeAll(async () => {
    await sql(
      `INSERT INTO opinions (book_id, kind, parent_id, stars, text, name, language, created_at)
       VALUES
       ('glasshouse-night', 'review', NULL, 4, 'Bello' || char(10) || 'davvero', 'Ada', 'it',
        '2026-12-30T10:00:00.000Z'),
       ('glasshouse-night', 'post', NULL, NULL, 'Domanda' || char(27) || '[2J', 'Bo', 'it',
        '2026-12-30T11:00:00.000Z'),
       ('glasshouse-night', 'post', NULL, NULL, 'Spam', 'Spammer', 'en',
        '2026-12-30T12:00:00.000Z')`,
    );
  }, 60_000);

  it('lists what waits, with its ids, and nothing that a terminal would obey', async () => {
    const listed = await moderate('pending');

    expect(listed).toContain('#1  review  glasshouse-night  4/5  it  2026-12-30 10:00');
    expect(listed).toContain('Ada: Bello\n');
    expect(listed).toContain('davvero');
    expect(listed).toContain('#2  post  glasshouse-night  it');
    expect(listed).toContain('#3');
    expect(listed).toContain('3 waiting.');
    expect(listed).not.toContain('\u001b');
  }, 60_000);

  it('approves, marks, refuses and takes down, erasing what is not to be shown', async () => {
    expect(await moderate('approve', '1', '2')).toContain('Approved: #1, #2.');
    expect(await moderate('spoiler', '1')).toContain('Marked as a spoiler: #1.');
    expect(await moderate('reject', '3')).toContain('Rejected and erased: #3.');
    expect(await moderate('remove', '2')).toContain('Removed and erased: #2.');

    expect(await all()).toEqual([
      { id: 1, status: 'approved', text: 'Bello\ndavvero', name: 'Ada', spoiler: 1 },
      { id: 2, status: 'removed', text: '', name: '', spoiler: 0 },
      { id: 3, status: 'rejected', text: '', name: '', spoiler: 0 },
    ]);
    expect(await moderate('pending')).toContain('Nothing is waiting.');
  }, 120_000);

  it('says which ids it could not change, and changes no other', async () => {
    // What was erased cannot be brought back.
    const output = await moderate('approve', '2', '3', '99');

    expect(output).toContain(
      'Not changed (no such contribution waiting, or its post is not shown): #2, #3, #99.',
    );
    expect(await moderate('spoiler', '1', '--off')).toContain('No longer a spoiler: #1.');
    expect((await all())?.[0]).toMatchObject({ spoiler: 0 });
  }, 60_000);

  it('fails, with how it is used, on what it does not understand', async () => {
    await expect(moderate('approve', 'all')).rejects.toMatchObject({
      code: 2,
      stderr: expect.stringContaining('Usage:'),
    });
  }, 30_000);
});

describe('which database it was', () => {
  const add = (id: number) =>
    sql(
      `INSERT INTO opinions (id, book_id, kind, text, name, language, created_at)
       VALUES (${id}, 'glasshouse-night', 'post', 'Testo', 'Cy', 'it', '2026-12-30T10:00:00.000Z')`,
    );

  it('is said before anything else, with the command for the site after', async () => {
    await add(51);
    const listed = await moderate('pending');
    expect(listed).toMatch(/^LOCAL TEST DATABASE: this is NOT the live site\.\n#51 /);
    expect(listed).toMatch(/\nFor the live site: npm run opinions:pending -- --remote\n$/);

    const approved = await moderate('approve', '51');
    expect(approved).toMatch(
      /^LOCAL TEST DATABASE: the live site has NOT changed\.\nApproved: #51\.\n/,
    );
    expect(approved).toContain('npm run opinions:approve -- 51 --remote');
    // The same number may be of something else there.
    expect(approved).toContain('ids of the live site are its own');
    expect(listed).not.toContain('are its own');
    await moderate('remove', '51');
  }, 60_000);

  it('is said of a failure too', async () => {
    const empty = await mkdtemp(join(tmpdir(), 'bivio-moderate-none-'));
    try {
      await expect(
        run(process.execPath, [script, 'remove', '1', '--persist-to', empty]),
      ).rejects.toMatchObject({
        code: 1,
        stderr: expect.stringMatching(
          /^LOCAL TEST DATABASE: the live site has NOT changed\. The command has failed\.\n[^]*no such table/,
        ),
      });
    } finally {
      await rm(empty, { recursive: true, force: true, maxRetries: 5 });
    }
  }, 60_000);

  it.each<[string, string[], Record<string, string>, string]>([
    ['--remote', ['remove', '52'], { npm_config_remote: 'true' }, 'remove -- 52 --remote'],
    [
      '--off and --remote',
      ['spoiler', '52'],
      { npm_config_remote: 'true', npm_config_offline: 'true' },
      'spoiler -- 52 --off --remote',
    ],
    [
      '--all and --remote',
      ['reject'],
      { npm_config_remote: 'true', npm_config_all: 'true' },
      'reject -- --all --remote',
    ],
  ])('nothing is done when npm has kept %s for itself', async (_name, args, env, right) => {
    const held = await started(args, env).catch((error: unknown) => error);
    expect(held).toMatchObject({ code: 2, stdout: '' });
    const { stderr } = held as { stderr: string };
    expect(stderr).toMatch(/^NOTHING HAS BEEN DONE/);
    expect(stderr).toContain('the live site has NOT changed');
    expect(stderr).toContain(`npm run opinions:${right}\n`);
  });

  it('nor when it has kept --off alone, which would do the opposite', async () => {
    await add(53);
    await moderate('spoiler', '53');
    await expect(started(['spoiler', '53'], { npm_config_offline: 'true' })).rejects.toMatchObject({
      code: 2,
      stderr: expect.stringContaining('npm run opinions:spoiler -- 53 --off\n'),
    });
    // An option that the command does not have is no reason to stop.
    await expect(
      started(['remove', '53'], { npm_config_offline: 'true', npm_config_all: 'true' }),
    ).resolves.toMatchObject({ stdout: expect.stringContaining('Removed and erased: #53.') });
  }, 60_000);
});

describe('moderating many, and what hangs from a post', () => {
  const add = (values: string) =>
    sql(
      `INSERT INTO opinions (id, book_id, kind, parent_id, stars, text, name, language, status, created_at)
       VALUES ${values}`,
    );
  const row = (id: number, status: string, parent: number | null = null, text = `t${id}`) =>
    `(${id}, 'glasshouse-night', '${parent === null ? 'post' : 'reply'}', ${parent}, NULL,
      '${text}', 'n${id}', 'it', '${status}', '2026-12-30T10:00:00.000Z')`;
  const kept = async (...ids: number[]) =>
    (await sql(
      `SELECT id, status, text, name FROM opinions WHERE id IN (${ids.join()}) ORDER BY id`,
    )) as { id: number; status: string; text: string; name: string }[];

  beforeAll(() => sql('DELETE FROM opinions'), 60_000);

  it('removes the replies of a post with it, erasing them too', async () => {
    await add(
      [
        row(101, 'approved'),
        row(102, 'approved', 101),
        row(103, 'pending', 101),
        row(104, 'approved'),
      ].join(),
    );

    const said = await moderate('remove', '101');

    expect(said).toContain('Removed and erased: #101, #102, #103.');
    expect(await kept(101, 102, 103, 104)).toEqual([
      { id: 101, status: 'removed', text: '', name: '' },
      { id: 102, status: 'removed', text: '', name: '' },
      { id: 103, status: 'removed', text: '', name: '' },
      { id: 104, status: 'approved', text: 't104', name: 'n104' },
    ]);
  }, 60_000);

  it('does not approve a reply to a post that is not shown', async () => {
    await add([row(201, 'removed', null, ''), row(202, 'pending', 201)].join());

    const said = await moderate('approve', '202');

    expect(said).toContain('Not changed');
    expect((await kept(202))[0]?.status).toBe('pending');
  }, 60_000);

  it('refuses all that waits at once, and nothing that is published', async () => {
    await add([row(301, 'pending'), row(302, 'pending'), row(303, 'approved')].join());

    const said = await moderate('reject', '--all');

    expect(said).toMatch(/Rejected and erased: \d+ contributions?\./);
    expect((await kept(301, 302, 303)).map(({ status }) => status)).toEqual([
      'rejected',
      'rejected',
      'approved',
    ]);
    expect(await moderate('pending')).toContain('Nothing is waiting.');
    expect(await moderate('reject', '--all')).toContain('Nothing is waiting.');
  }, 60_000);

  it('tells what is unusual in a name, and whether it is like one kept aside', async () => {
    await add(row(501, 'pending').replace("'n501'", "'Mirc\u00f6sa'"));
    await add(row(502, 'pending').replace("'n502'", "'Ada'"));

    const listed = await moderate('pending');
    const block = (id: number) => listed.split('\n\n').find((one) => one.includes(`#${id} `));

    expect(block(501)).toContain('\n  ! U+00F6 · simile a un nome riservato\n');
    expect(block(502)).not.toContain('!');
    await moderate('reject', '501', '502');
  }, 60_000);

  it('lists a hundred at a time', async () => {
    await add(Array.from({ length: 101 }, (_, index) => row(600 + index, 'pending')).join());

    const listed = await moderate('pending');

    expect(listed).toContain('100 waiting.');
    expect(listed).toContain('#699 ');
    expect(listed).not.toContain('#700 ');
    await moderate('reject', '--all');
  }, 60_000);

  it('shows as codes what cannot be seen', async () => {
    await add(row(401, 'pending', null, 'a\u200bb\u{2060}c'));

    const listed = await moderate('pending');

    expect(listed).toContain('a<U+200B>b<U+2060>c');
    expect(listed).not.toContain('\u200b');
  }, 60_000);
});
