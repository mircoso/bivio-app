/**
 * What is committed is what is published: adverts are switched on by deciding it, here too, never
 * by a value left behind.
 */
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ADS } from '../src/support/ads';

// Read as the module is loaded: before each test the setup forces the value the tests start from.
const committed = ADS.provider;

describe('the configuration as committed', () => {
  // `build/house-state.ts` says when the run is the one with adverts switched on.
  it.skipIf(process.env.BIVIO_ADS === 'house')('has the adverts switched off', () => {
    expect(committed).toBe('none');
  });
});
