// @vitest-environment node
/**
 * The checks made before publishing run also where the repository is reached through a link, such
 * as a junction of Windows: a check that then says nothing would let everything through.
 */
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const folder = mkdtempSync(join(tmpdir(), 'bivio-link-'));
/** Removed by themselves, before the rest: what they lead to is not theirs to remove. */
const links: string[] = [];

function linkTo(target: string, name: string) {
  const link = join(folder, name);
  symlinkSync(target, link, 'junction');
  links.push(link);
  return link;
}

const run = (script: string, ...args: string[]) =>
  spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { PATH: '' } });

beforeAll(() => {
  // A copy of the guard of the adverts, beside a configuration that has them on.
  mkdirSync(join(folder, 'on/build'), { recursive: true });
  mkdirSync(join(folder, 'on/src/support'), { recursive: true });
  writeFileSync(join(folder, 'on/package.json'), '{ "type": "module" }');
  writeFileSync(join(folder, 'on/src/support/ads.ts'), "export const ADS = { provider: 'house' };");
  copyFileSync(
    fileURLToPath(new URL('../build/deploy-guard.ts', import.meta.url)),
    join(folder, 'on/build/deploy-guard.ts'),
  );
});

afterAll(() => {
  links.forEach((link) => unlinkSync(link));
  rmSync(folder, { recursive: true, force: true });
});

describe('reached through a link', () => {
  it('the guard of the adverts still refuses', () => {
    const link = linkTo(join(folder, 'on'), 'linked-on');

    const { status, stderr } = run(join(link, 'build/deploy-guard.ts'));

    expect(stderr).toContain('Not published');
    expect(status).toBe(1);
  });

  it('the check of the database still stops', () => {
    const link = linkTo(fileURLToPath(new URL('../scripts', import.meta.url)), 'linked-scripts');
    const config = join(folder, 'empty.jsonc');
    writeFileSync(config, '{}');

    const { status, stderr } = run(join(link, 'check-deploy.ts'), config);

    expect(stderr).toContain('Nothing was published');
    expect(status).toBe(1);
  });
});
