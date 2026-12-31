/**
 * Runs a command as with the house adverts switched on:
 * `node apps/web/build/house-state.ts "npm test"`. Every test has to pass in both states.
 *
 * Nothing is written: the command is only given `BIVIO_ADS=house`, which the builds for development
 * and tests read and the one that is published does not.
 */
import { spawnSync } from 'node:child_process';

const command = process.argv[2];
if (!command) {
  console.error('Usage: node apps/web/build/house-state.ts "<command>"');
  process.exit(2);
}

process.exitCode =
  spawnSync(command, {
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, BIVIO_ADS: 'house' },
  }).status ?? 1;
