import { defineConfig } from 'vitest/config';

// `npm run match` runs one headless AI-versus-AI match as a "test" so it gets the TypeScript
// transform and the project's module resolution without a separate build step.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/match.run.ts'],
    testTimeout: 600_000,
    reporters: ['dot'],
  },
});
