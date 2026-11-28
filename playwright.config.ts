import { defineConfig } from '@playwright/test';

// PW_CHROMIUM_PATH lets a sandbox with a pre-installed Chromium run the tests
// without downloading browsers. CI uses `npx playwright install chromium`.
const executablePath = process.env['PW_CHROMIUM_PATH'];

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  // Software-GL runners draw 10,000 soldiers at a few frames per second, and the look work
  // (PBR, shadows) costs more fragment time on the CPU, so waits are generous. A loaded GitHub
  // runner took 18 minutes for the whole suite and timed out single tests that take 20 s locally,
  // so CI gets twice the per-test time. Local runs keep the tighter limit.
  timeout: process.env['CI'] ? 180_000 : 90_000,
  expect: { timeout: 30_000 },
  forbidOnly: !!process.env['CI'],
  retries: 0,
  reporter: process.env['CI'] ? [['github'], ['list']] : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'off',
    launchOptions: executablePath ? { executablePath, args: ['--no-sandbox'] } : {},
  },
  webServer: {
    // Serves the production build (run `npm run build` first).
    command: 'npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env['CI'],
  },
});
