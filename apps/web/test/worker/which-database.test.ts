// @vitest-environment node
/** What the commands on the database say of which one it was, the local one or that of the site. */
import { describe, expect, it } from 'vitest';
import { answer, heldByNpm, onTheSite, where } from '../../scripts/which-database';

const command = { script: 'opinions:approve', args: ['12', '15'], remote: false };

describe('which database it was', () => {
  it('is said first, and that the site is as it was unless it was that one', () => {
    expect(where(command)).toBe('LOCAL TEST DATABASE: the live site has NOT changed.');
    expect(where({ ...command, reads: true })).toBe(
      'LOCAL TEST DATABASE: this is NOT the live site.',
    );
    for (const reads of [true, false]) {
      expect(where({ ...command, reads, remote: true })).toMatch(/^LIVE SITE/);
    }
  });

  it('comes with the command for the site, only when it was not the site', () => {
    expect(answer(command, 'Done.')).toBe(
      'LOCAL TEST DATABASE: the live site has NOT changed.\nDone.\n' +
        'For the live site: npm run opinions:approve -- 12 15 --remote',
    );
    expect(answer({ ...command, remote: true }, 'Done.')).toMatch(/^LIVE SITE[^\n]*\nDone\.$/);
  });
});

describe('the command for the site', () => {
  it('is the one that was given, on the other database', () => {
    expect(onTheSite('ads:off', [])).toBe('npm run ads:off -- --remote');
    expect(onTheSite('opinions:spoiler', ['15', '--off', '--local'])).toBe(
      'npm run opinions:spoiler -- 15 --off --remote',
    );
    expect(onTheSite('opinions:remove', ['--remote', '--persist-to', 'a-folder', '12'])).toBe(
      'npm run opinions:remove -- 12 --remote',
    );
  });
});

describe('what npm has kept for itself', () => {
  it('is seen in what it leaves in the environment', () => {
    expect(heldByNpm(['off'], ['remote'], { npm_config_remote: 'true' })).toEqual(['remote']);
    expect(heldByNpm(['off'], ['remote'], {})).toEqual([]);
    // `--no-remote`.
    expect(heldByNpm(['off'], ['remote'], { npm_config_remote: '' })).toEqual([]);
    expect(heldByNpm(['off'], ['remote'], { npm_config_remote: 'false' })).toEqual([]);
    // Given twice, it has come through as well.
    expect(heldByNpm(['off', '--remote'], ['remote'], { npm_config_remote: 'true' })).toEqual([]);
    expect(
      heldByNpm(['spoiler', '3', '--remote'], ['remote', 'off'], { npm_config_offline: 'true' }),
    ).toEqual(['off']);
  });
});
