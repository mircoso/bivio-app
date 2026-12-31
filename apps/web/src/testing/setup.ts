import { cleanup, configure } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import { ADS } from '../support/ads';

// On a busy machine the first screen can take more than the second waited for by default.
configure({ asyncUtilTimeout: 4_000 });

beforeEach(() => {
  // The tests say themselves when adverts are on: not what is committed.
  ADS.provider = 'none';
  // Some tests run without a browser.
  if (typeof window !== 'undefined') {
    localStorage.clear();
    window.location.hash = '';
  }
});

afterEach(cleanup);
