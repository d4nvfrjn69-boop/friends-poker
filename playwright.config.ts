import { defineConfig } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { inviteToken, INVITE_COOKIE } from './server/invite.ts';

// Pick a free port each run (a stale server on a fixed port made runs fail with "already used").
function freePort(): number {
  const out = execFileSync(process.execPath, ['-e', "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})"], { encoding: 'utf8' });
  return Number(out.trim());
}
const PORT = Number(process.env.E2E_PORT) || freePort();
process.env.E2E_PORT = String(PORT); // workers inherit the same port
// Anti chip-farming sign-up cap for the e2e server only (product default 8 per network per day). All e2e players come from
// 127.0.0.1 and share one server DB, so the whole suite must fit under it: with 50, the 4 new reserved-name-toast
// sign-ups pushed the suite to exactly 50 and tap-negative's next sign-up was refused (gate 49801334625, 0/12).
const DB = `data/e2e-${Date.now()}.db`;
// Invite gate on for the whole suite (Dec 16 2026): every context starts with the invite cookie (test-only code), so all
// specs play through the gate; invite-gate.spec.ts clears it to check the refusals.
export const E2E_INVITE_CODE = 'e2e-only-invite-code-not-secret';
export default defineConfig({
  testDir: 'tests/e2e',
  testIgnore: '**/superseded/**', // old one-test friends.spec.ts is kept there, not run (see tests/e2e/FRIENDS-SPLIT-COVERAGE.md)
  timeout: 240_000,
  workers: 1,
  reporter: [['list']],
  expect: { timeout: 15_000 },
  use: { actionTimeout: 15_000, baseURL: `http://127.0.0.1:${PORT}`, browserName: 'webkit', storageState: { cookies: [{ name: INVITE_COOKIE, value: inviteToken(E2E_INVITE_CODE), domain: '127.0.0.1', path: '/', expires: -1, httpOnly: true, secure: false, sameSite: 'Lax' }], origins: [] }, trace: process.env.E2E_TRACE === 'off' ? 'off' : 'retain-on-failure', video: process.env.E2E_TRACE === 'off' ? 'off' : 'retain-on-failure', screenshot: process.env.E2E_TRACE === 'off' ? 'off' : 'only-on-failure' },
  webServer: {
    command: `npx tsx server/main.ts`,
    url: `http://127.0.0.1:${PORT}/healthz`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: { PORT: String(PORT), DB_FILE: DB, POKER_TEST_HOOKS: '1', POKER_RESULT_MS: '900', POKER_START_MS: '200', POKER_RUNOUT_MS: '500', POKER_GRACE_MS: '4000', POKER_SNG_LEVEL_MS: '8000', POKER_SIGNUPS_PER_IP: '200', POKER_DAILY_PER_IP: '50', INVITE_CODE: E2E_INVITE_CODE, INVITE_FAILS_PER_IP: '50', /* e2e only: the suite sends 6 code tries from 127.0.0.1 (gate 49973944751: 6th try got 429). Product default 5 unchanged; unit invite-gate still checks the 429. */ ...(process.env.E2E_DEBUG_LOG ? { POKER_DEBUG_LOG: process.env.E2E_DEBUG_LOG } : {}) },
  },
});
