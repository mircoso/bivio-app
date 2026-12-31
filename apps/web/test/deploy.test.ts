// @vitest-environment node
/** What is looked at before publishing, so that a half set up app is never published. */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { moderationWarning, problemsBeforeDeploy } from '../scripts/check-deploy';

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
