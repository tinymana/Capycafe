import { defineConfig } from '@playwright/test';

// Runs against the production build (`npm run build` first) plus a local room service.
// Set PW_CHROME_PATH to use an installed Chrome instead of Playwright's own Chromium
// (otherwise run `npx playwright install chromium` once).
const executablePath = process.env.PW_CHROME_PATH || undefined;

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    reducedMotion: 'reduce',
    launchOptions: { executablePath },
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node server/dist/index.js',
      url: 'http://localhost:8788/healthz',
      env: { PORT: '8788', PAUSE_MS: '20000' },
      reuseExistingServer: false,
    },
    {
      command: 'npx vite preview --port 4173 --strictPort --bypass-lock',
      url: 'http://localhost:4173',
      reuseExistingServer: true,
    },
    {
      // The whole site: website at / and the game at /play/.
      command: 'npx vite preview --port 4174 --strictPort --outDir dist --bypass-lock',
      url: 'http://localhost:4174',
      reuseExistingServer: true,
    },
  ],
});
