import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  // The tests switch adverts on by the address, as those of a browser do.
  // The unit tests say for themselves when adverts are on, whatever the run.
  define: { __WITH_ADS__: 'true', __ADS_OF_RUN__: 'null' },
  test: {
    // happy-dom rather than jsdom: current jsdom releases need a newer Node 24 than the minimum
    // this repository supports.
    environment: 'happy-dom',
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.ts'],
    restoreMocks: true,
    setupFiles: ['src/testing/setup.ts'],
    // Longer than what a test waits for on the page: see the setup file.
    testTimeout: 15_000,
  },
});
