// @vitest-environment node
/** What is looked at before publishing, so that a half set up app is never published. */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { cachingWarning, moderationWarning, problemsBeforeDeploy } from '../scripts/check-deploy';

const script = fileURLToPath(new URL('../scripts/check-deploy.ts', import.meta.url));
const folder = mkdtempSync(join(tmpdir(), 'bivio-deploy-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const ZEROS = '00000000-0000-0000-0000-000000000000';
const config = (id?: string) =>
  `// a comment\n{ "d1_databases": [${id === undefined ? '' : `{ "binding": "DB", "database_id": "${id}" }`}] }`;

describe('the app as it is', () => {
  it('has its database, and can be published', () => {
    const text = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');

    expect(problemsBeforeDeploy(text)).toEqual([]);
  });
});

describe('before publishing', () => {
  it('there is a database of the opinions, with its own id', () => {
    expect(problemsBeforeDeploy(config('12345678-1234-4321-abcd-1234567890ab'))).toEqual([]);
  });

  it.each([
    ['the id is still of zeros', config(ZEROS)],
    ['the id is empty', config('')],
    ['there is no database', config()],
    ['the file cannot be read', '{'],
  ])('it stops where %s', (_case, text) => {
    expect(problemsBeforeDeploy(text).join()).toMatch(/database/);
  });

  it('it stops loudly, and says what to do', () => {
    const file = join(folder, 'wrangler.jsonc');
    writeFileSync(file, config(ZEROS));

    const { status, stderr } = spawnSync(process.execPath, [script, file], { encoding: 'utf8' });

    expect(status).toBe(1);
    expect(stderr).toContain('Nothing was published');
    expect(stderr).toContain('wrangler d1 create bivio --jurisdiction=eu');
  });

  it('it lets a set up app through', () => {
    const file = join(folder, 'ready.jsonc');
    writeFileSync(file, config('12345678-1234-4321-abcd-1234567890ab'));

    expect(spawnSync(process.execPath, [script, file]).status).toBe(0);
  });
});

describe('the key of the moderation page, before publishing', () => {
  const secrets = (...names: string[]) =>
    Promise.resolve(JSON.stringify(names.map((name) => ({ name, type: 'secret_text' }))));

  it('is not spoken of when it is set', async () => {
    expect(
      await moderationWarning(() => secrets('OTHER', 'MODERATION_KEY', 'MODERATION_TOTP')),
    ).toBeNull();
  });

  it.each([
    ['there is no secret', () => secrets()],
    ['there are only others', () => secrets('OTHER', 'MODERATION_KEY_OLD')],
  ])('is asked for when %s, with how to set it', async (_case, list) => {
    const warning = await moderationWarning(list);

    expect(warning).toContain('no moderation page');
    expect(warning).toContain('npx wrangler secret put MODERATION_KEY');
    expect(warning).toContain('npm run moderation:enroll');
  });

  it('of its two secrets only the one that is missing is asked for', async () => {
    const codes = await moderationWarning(() => secrets('MODERATION_KEY'));
    expect(codes).toContain('no moderation page');
    expect(codes).toContain('npm run moderation:enroll');
    expect(codes).not.toContain('secret put MODERATION_KEY');

    const key = await moderationWarning(() => secrets('MODERATION_TOTP'));
    expect(key).toContain('no moderation page');
    expect(key).toContain('npx wrangler secret put MODERATION_KEY');
    expect(key).not.toContain('moderation:enroll');
  });

  it.each([
    ['the secrets cannot be read', () => Promise.reject(new Error('Not logged in: token 123'))],
    ['the answer is not a list', () => Promise.resolve('Something else')],
    ['the answer is a list of something else', () => Promise.resolve('[null, 3]')],
  ])('is said not to be known when %s, and nothing stops', async (_case, list) => {
    const warning = await moderationWarning(list);

    expect(warning).toContain('could not be checked');
    expect(warning).not.toContain('123');
  });
});

describe('the books given out by the server, as they arrive from the site', () => {
  const text = JSON.stringify({ vars: { OFFICIAL_HOST: 'books.example' } });
  const FILE = 'new-books/one/B00k.json';
  const AS_WRITTEN = 'public, max-age=0, must-revalidate';
  /** A site whose list has these files, each given with this header; and what was asked of it. */
  const site = (files: string[], header?: string, status = 200) => {
    const asked: string[] = [];
    const get = async (address: string) => {
      asked.push(address);
      return address.endsWith('/shelf.json')
        ? Response.json({ format: 1, add: files.map((file) => ({ file })), hide: [] })
        : new Response('{}', { status, headers: header ? { 'cache-control': header } : {} });
    };
    return { asked, get };
  };

  it('are not spoken of when their header is the one of the server', async () => {
    const { asked, get } = site(['books/moved.B00k.json', FILE], AS_WRITTEN);

    expect(await cachingWarning(text, get)).toBeNull();
    expect(asked).toEqual([
      'https://books.example/new-books/shelf.json',
      `https://books.example/${FILE}`,
    ]);
  });

  it.each(['public, max-age=14400, must-revalidate', undefined])(
    'are spoken of when it has become %s, with where to look',
    async (header) => {
      const warning = await cachingWarning(text, site([FILE], header).get);

      expect(warning).toContain('Browser Cache TTL');
      expect(warning).toContain(AS_WRITTEN);
    },
  );

  it.each<[string, string, (address: string) => Promise<Response>]>([
    ['none is given out', text, site([]).get],
    ['only one that is part of the app is listed', text, site(['books/moved.B00k.json']).get],
    ['it has just been withdrawn', text, site([FILE], undefined, 404).get],
    ['the site has no such list yet', text, async () => new Response('', { status: 404 })],
    ['a copy has no official address', '{}', () => Promise.reject(new Error('asked'))],
  ])('are not spoken of when %s', async (_case, configuration, get) => {
    expect(await cachingWarning(configuration, get)).toBeNull();
  });

  it.each<[string, (address: string) => Promise<Response>]>([
    ['the site cannot be reached', () => Promise.reject(new Error('no network'))],
    ['it answers something else', async () => new Response('<p>Hello</p>')],
  ])('are said not to be known when %s', async (_case, get) => {
    expect(await cachingWarning(text, get)).toContain('could not be checked');
  });
});
