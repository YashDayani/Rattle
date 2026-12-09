import { defineConfig } from 'vitest/config';

/** WebdriverIO owns tests/e2e; Vitest runs the unit and package tests. */
export default defineConfig({
  test: {
    exclude: ['tests/e2e/**', '**/node_modules/**', '**/dist/**'],
  },
});
