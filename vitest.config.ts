import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // kerala-movie-comparison is a self-contained app with its own node:test
    // suite and dependencies; vitest only owns the ShowScout packages here.
    exclude: ['**/node_modules/**', '**/dist/**', 'kerala-movie-comparison/**', '.agents/**'],
  },
});
