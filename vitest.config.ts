import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // kerala-movie-comparison and .agents skills use node:test, not Vitest;
    // vitest only owns the ShowScout packages here.
    exclude: ['**/node_modules/**', '**/dist/**', 'kerala-movie-comparison/**', '.agents/**'],
  },
});
