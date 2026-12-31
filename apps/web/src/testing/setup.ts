import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import { ADS } from '../support/ads';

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
