// @vitest-environment node
/** What is looked at before publishing, so that a half set up app is never published. */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { problemsBeforeDeploy } from '../scripts/check-deploy';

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
