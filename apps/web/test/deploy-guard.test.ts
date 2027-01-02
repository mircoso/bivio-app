// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { refusal } from '../build/deploy-guard';
import pkg from '../package.json';

describe('publishing', () => {
  it('goes on with the adverts switched off', () => {
    expect(refusal('none', {})).toBeNull();
  });

  it('goes on with the adverts of Google, which the number of their unit switches on', () => {
    expect(refusal('adsense', {})).toBeNull();
  });

  it('is refused with the adverts of the house switched on, unless it is said that they are meant', () => {
    expect(refusal('house', {})).toContain('BIVIO_PUBLISH_ADS=yes');
    expect(refusal('house', { BIVIO_PUBLISH_ADS: '1' })).not.toBeNull();
    // The variable of the tests does not publish.
    expect(refusal('house', { BIVIO_ADS: 'house' })).not.toBeNull();
    expect(refusal('house', { BIVIO_PUBLISH_ADS: 'yes' })).toBeNull();
  });

  it('asks before building anything, and then does what it did', () => {
    // npm runs it before `deploy`, which is as it was.
    expect(pkg.scripts.predeploy).toBe('node build/deploy-guard.ts');
    const script = fileURLToPath(new URL('../build/deploy-guard.ts', import.meta.url));
    // With the word said, whatever is committed goes on.
    const env = { ...process.env, BIVIO_PUBLISH_ADS: 'yes' };
    expect(() => execFileSync(process.execPath, [script], { env, stdio: 'pipe' })).not.toThrow();
  });
});
