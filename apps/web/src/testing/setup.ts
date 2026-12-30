import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';

beforeEach(() => {
  // Some tests run without a browser.
  if (typeof window !== 'undefined') {
    localStorage.clear();
    window.location.hash = '';
  }
});

afterEach(cleanup);
