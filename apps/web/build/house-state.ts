/**
 * Runs a command as with the house adverts switched on:
 * `node apps/web/build/house-state.ts "npm test"`. Every test has to pass in both states.
 * With `adsense` after the command, it is Google's that are on.
 *
 * Nothing is written: the command is only given `BIVIO_ADS`, which the builds for development
 * and tests read and the one that is published does not.
 */
import { spawnSync } from 'node:child_process';

const [, , command, provider = 'house'] = process.argv;
if (!command || !['house', 'adsense'].includes(provider)) {
  console.error('Usage: node apps/web/build/house-state.ts "<command>" [house|adsense]');
  process.exit(2);
}

process.exitCode =
  spawnSync(command, {
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, BIVIO_ADS: provider },
  }).status ?? 1;
