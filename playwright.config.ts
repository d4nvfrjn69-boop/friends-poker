import { defineConfig } from '@playwright/test';

const PORT = 8799;
const DB = `data/e2e-${Date.now()}.db`;
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 240_000,
  workers: 1,
  reporter: [['list']],
  expect: { timeout: 15_000 },
  use: { actionTimeout: 15_000, baseURL: `http://127.0.0.1:${PORT}`, browserName: 'webkit', trace: 'off' },
  webServer: {
    command: `npx tsx server/main.ts`,
    url: `http://127.0.0.1:${PORT}/healthz`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: { PORT: String(PORT), DB_FILE: DB, POKER_TEST_HOOKS: '1', POKER_RESULT_MS: '900', POKER_START_MS: '200', POKER_RUNOUT_MS: '500', POKER_GRACE_MS: '4000', POKER_SIGNUPS_PER_IP: '50', POKER_DAILY_PER_IP: '50' },
  },
});
