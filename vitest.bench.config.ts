import { defineConfig } from 'vitest/config';

// Sim benchmarks run as ordinary tests in their own config (Vitest 5 has no `bench`
// function), so `npm test` stays fast and quiet while `npm run bench` times the tick.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.bench.ts'],
    testTimeout: 120_000,
    // One file at a time and no parallel workers competing for the CPU.
    fileParallelism: false,
  },
});
