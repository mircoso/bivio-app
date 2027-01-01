import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The first of a file takes seconds while the others fill the machine, and more with coverage.
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/testing/**'],
      reporter: ['text', 'text-summary'],
      thresholds: { lines: 90 },
    },
  },
});
