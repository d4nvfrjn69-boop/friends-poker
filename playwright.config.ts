import { defineConfig } from '@playwright/test';
import { execFileSync } from 'node:child_process';

// Pick a free port each run (a stale server on a fixed port made runs fail with "already used").
function freePort(): number {
  const out = execFileSync(process.execPath, ['-e', "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})"], { encoding: 'utf8' });
  return Number(out.trim());
}
const PORT = Number(process.env.E2E_PORT) || freePort();
process.env.E2E_PORT = String(PORT); // workers inherit the same port
const DB = `data/e2e-${Date.now()}.db`;
export default defineConfig({
  testDir: 'tests/e2e',
  testIgnore: '**/superseded/**', // old one-test friends.spec.ts is kept there, not run (see tests/e2e/FRIENDS-SPLIT-COVERAGE.md)
  timeout: 240_000,
  workers: 1,
  reporter: [['list']],
  expect: { timeout: 15_000 },
  use: { actionTimeout: 15_000, baseURL: `http://127.0.0.1:${PORT}`, browserName: 'webkit', trace: process.env.E2E_TRACE === 'off' ? 'off' : 'retain-on-failure', video: process.env.E2E_TRACE === 'off' ? 'off' : 'retain-on-failure', screenshot: process.env.E2E_TRACE === 'off' ? 'off' : 'only-on-failure' },
  webServer: {
    command: `npx tsx server/main.ts`,
    url: `http://127.0.0.1:${PORT}/healthz`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: { PORT: String(PORT), DB_FILE: DB, POKER_TEST_HOOKS: '1', POKER_RESULT_MS: '900', POKER_START_MS: '200', POKER_RUNOUT_MS: '500', POKER_GRACE_MS: '4000', POKER_SNG_LEVEL_MS: '8000', POKER_SIGNUPS_PER_IP: '50', POKER_DAILY_PER_IP: '50', ...(process.env.E2E_DEBUG_LOG ? { POKER_DEBUG_LOG: process.env.E2E_DEBUG_LOG } : {}) },
  },
});
