// Invite panel from a LAN-style address, and after a real server restart (Paul's QR r1: must-fix 2, should-fix 1 and 3).
// Starts its OWN server bound to this computer's non-loopback IPv4 address only (no test hooks, throwaway database), so the
// page origin is http://<lan-ip>:<port> like a phone on the same Wi-Fi would see it. Stops it and starts it again on the same
// database: the host has no invite text any more (only hashes are stored) and must still get the panel, a New invite
// button and a working QR. Also: the invite token leaves the address bar once a request is pending, and an approved member
// opening an old (replaced) link walks in.
import { test, expect, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { createServer } from 'node:net';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { checkInviteQrLayout, decodeRenderedQr, zbarAvailable } from './qr.ts';
import { ConsoleGate } from './console-gate.ts';

const OUT = process.env.SHOTS_DIR ?? join(process.cwd(), 'test-results/shots');
const IPAD = { width: 1194, height: 834 };
const PHONE = { width: 390, height: 844 };

function lanIp(): string | null {
  for (const list of Object.values(networkInterfaces()))
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.') && !a.address.startsWith('172.17.')) return a.address;
  for (const list of Object.values(networkInterfaces()))
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
  return null;
}
const freePort = () =>
  new Promise<number>((res, rej) => {
    const s = createServer();
    s.listen(0, '0.0.0.0', () => {
      const p = (s.address() as any).port;
      s.close(() => res(p));
    });
    s.on('error', rej);
  });

class Srv {
  proc: ChildProcess | null = null;
  /** Set by the test: told when the deliberate stop begins and when the restarted server is healthy again. */
  constructor(public host: string, public port: number, public db: string, public gate?: ConsoleGate) {}
  async start(restart = false) {
    this.proc = spawn(process.execPath, ['node_modules/.bin/tsx', 'server/main.ts'], {
      env: { ...process.env, HOST: this.host, PORT: String(this.port), DB_FILE: this.db, POKER_SIGNUPS_PER_IP: '50', POKER_DAILY_PER_IP: '50', POKER_TEST_HOOKS: '' },
      stdio: 'ignore',
    });
    const end = performance.now() + 30_000;
    for (;;) {
      try {
        const r = await fetch(`http://${this.host}:${this.port}/healthz`);
        if (r.ok) {
          if (restart) this.gate?.close();
          return;
        }
      } catch {}
      if (performance.now() > end) throw new Error('own server did not start');
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  async stop(deliberate = false) {
    const p = this.proc;
    if (!p) return;
    if (deliberate) this.gate?.open();
    this.proc = null;
    await new Promise<void>((res) => {
      p.once('exit', () => res());
      p.kill('SIGTERM');
      setTimeout(() => p.kill('SIGKILL'), 8000);
    });
  }
}

async function signup(page: Page, name: string) {
  await page.getByTestId('age-ok').click();
  await page.getByTestId('nickname').fill(name);
  await page.getByTestId('signup').click();
}
async function openInvite(page: Page) {
  await page.getByTestId('menu').click();
  await page.getByTestId('invite-open').click();
}

test('invite panel from a LAN address, after a server restart, token out of the address bar, member with an old link', async ({ browser }) => {
  const ip = lanIp();
  test.skip(!ip, 'no non-loopback IPv4 address on this computer');
  mkdirSync('data', { recursive: true });
  const db = `data/e2e-restart-${Date.now()}.db`;
  const gate = new ConsoleGate();
  const srv = new Srv(ip!, await freePort(), db, gate);
  const origin = `http://${srv.host}:${srv.port}`;
  const bad: string[] = [];
  const watch = (p: Page) => {
    // the one allowed console error (WebSocket refused) is ignored only inside the deliberate stop/start window; see console-gate.ts
    p.on('console', (m) => m.type() === 'error' && gate.error(m.text()));
    p.on('pageerror', (e) => gate.failures.push('pageerror: ' + e.message));
    p.on('response', (r) => r.status() >= 400 && bad.push(`${r.status()} ${new URL(r.url()).pathname}`));
  };
  await srv.start();
  try {
    const hostCtx = await browser.newContext({ viewport: IPAD, deviceScaleFactor: 1 });
    const H = await hostCtx.newPage();
    watch(H);
    await H.goto(origin + '/');
    await signup(H, 'Hosty');
    await H.getByTestId('create').click();
    await expect(H.getByTestId('table-name')).toBeVisible();
    await openInvite(H);

    // 1) LAN-style origin: the link and QR use it, and there is no "only works on this computer" warning
    await expect(H.getByTestId('invite-qr')).toBeVisible();
    await expect(H.getByTestId('invite-loopback-warning')).toHaveCount(0);
    const link1 = await H.getByTestId('invite-link').inputValue();
    expect(link1.startsWith(origin + '/j/')).toBe(true);
    for (const vp of [IPAD, PHONE]) {
      await H.setViewportSize(vp);
      await H.waitForTimeout(250);
      await checkInviteQrLayout(H, `LAN invite panel ${vp.width}x${vp.height}`);
      const dec = await decodeRenderedQr(H, join(OUT, 'qr-decode'), `invite-qr-lan-${vp.width}x${vp.height}`);
      if (zbarAvailable) expect(dec, `LAN QR decodes at ${vp.width}x${vp.height}`).toBe(link1);
      await H.screenshot({ path: join(OUT, `04-invite-${vp.width}x${vp.height}.png`) });
    }
    await H.setViewportSize(IPAD);

    // 2) a guest uses the link: pending -> the token is gone from the address bar
    const gCtx = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 1 });
    const G = await gCtx.newPage();
    watch(G);
    await G.goto(link1);
    await signup(G, 'Gus');
    await expect(G.getByTestId('pending')).toBeVisible();
    expect(new URL(G.url()).pathname, 'invite token must leave the address bar once pending').toBe('/');
    expect(G.url()).not.toContain(link1.split('/j/')[1]);
    expect(await G.evaluate(() => history.length)).toBeLessThanOrEqual(3);

    // 3) host approves; guest gets in; the address bar is /t/<id>
    await H.keyboard.press('Escape');
    await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });
    await H.getByTestId('menu').click();
    await H.getByTestId('host-open').click();
    await H.getByTestId('approve-Gus').click();
    await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });
    await expect(G.getByTestId('table-name')).toBeVisible();
    expect(new URL(G.url()).pathname).toMatch(/^\/t\/[A-Z2-9]{16}$/);
    const tablePath = new URL(H.url()).pathname;

    // 4) the host replaces the invite: link1 is revoked. The approved member still gets in with the OLD link.
    await openInvite(H);
    await H.getByTestId('invite-new').click();
    await expect.poll(async () => H.getByTestId('invite-link').inputValue()).not.toBe(link1);
    await G.goto(link1);
    await expect(G.getByTestId('table-name')).toBeVisible();
    expect(new URL(G.url()).pathname, 'member with an old link lands on the table, token removed').toMatch(/^\/t\/[A-Z2-9]{16}$/);
    // a stranger with the same old link is refused
    const sCtx = await browser.newContext({ viewport: PHONE });
    const St = await sCtx.newPage();
    watch(St);
    await St.goto(link1);
    await signup(St, 'Stan');
    await expect(St.getByTestId('toast-error')).toHaveAttribute('data-code', 'badInvite');
    await sCtx.close();
    await gCtx.close();

    // 5) REAL server restart on the same database
    await srv.stop(true);
    await srv.start(true);
    await H.goto(origin + tablePath);
    await expect(H.getByTestId('table-name')).toBeVisible();
    await openInvite(H);
    await expect(H.getByText('Only the host can do that.')).toHaveCount(0);
    await expect(H.getByTestId('invite-none')).toBeVisible();
    await expect(H.getByTestId('invite-qr')).toHaveCount(0);
    await expect(H.getByTestId('invite-new')).toBeVisible();
    // 04c: both sizes at the SAME moment, after the restart and BEFORE New invite is tapped
    for (const vp of [IPAD, PHONE]) {
      await H.setViewportSize(vp);
      await H.waitForTimeout(250);
      await expect(H.getByTestId('invite-none')).toBeVisible();
      await H.screenshot({ path: join(OUT, `04c-invite-after-restart-${vp.width}x${vp.height}.png`) });
    }
    await H.setViewportSize(IPAD);
    await H.getByTestId('invite-new').click();
    await expect(H.getByTestId('invite-qr')).toBeVisible();
    const link3 = await H.getByTestId('invite-link').inputValue();
    expect(link3.startsWith(origin + '/j/')).toBe(true);
    expect(link3).not.toBe(link1);
    for (const vp of [IPAD, PHONE]) {
      await H.setViewportSize(vp);
      await H.waitForTimeout(250);
      await checkInviteQrLayout(H, `after restart ${vp.width}x${vp.height}`);
      const dec = await decodeRenderedQr(H, join(OUT, 'qr-decode'), `invite-qr-after-restart-${vp.width}x${vp.height}`);
      if (zbarAvailable) expect(dec, `QR after restart decodes at ${vp.width}x${vp.height}`).toBe(link3);
    }

    // 6) the new link works for a new guest after the restart
    const g2 = await browser.newContext({ viewport: PHONE });
    const G2 = await g2.newPage();
    watch(G2);
    await G2.goto(link3);
    await signup(G2, 'Gwen');
    await expect(G2.getByTestId('pending')).toBeVisible();
    await g2.close();
    await hostCtx.close();
    test.info().annotations.push({ type: 'allowed-console-errors', description: `${gate.allowed.length} WebSocket refusal(s) ignored inside the deliberate stop/start window` });
    expect(gate.failures, 'console errors (the WebSocket refusal during the deliberate server stop/start is the only allowance)').toEqual([]);
    // Only responses on this allow-list may be 4xx, each written as "<status> <exact path>". Anything else fails.
    // (The old filter let every 4xx on any /j/<token> path through.) The list is empty: every page and asset this test loads,
    // including the invite links, is served with a status below 400 (checked in runs of this spec).
    const EXPECTED_4XX: string[] = [];
    expect(bad.filter((b) => !EXPECTED_4XX.includes(b)), 'unexpected HTTP >= 400 (status and exact path)').toEqual([]);
  } finally {
    await srv.stop();
    for (const f of [db, db + '-wal', db + '-shm']) rmSync(f, { force: true });
  }
});

// The allowance in the test above is narrow: the same "WebSocket ... failed ... Connection refused" error OUTSIDE a deliberate stop/start window
// still fails. Real WebKit, a real refused socket (a port nobody listens on), no restart window open.
test('console-error allowance: a WebSocket refusal outside the stop/start window is still a failure; inside the window it is ignored', async ({ browser }) => {
  const dead = await freePort(); // nothing listens here
  const gate = new ConsoleGate();
  const ctx = await browser.newContext({ viewport: PHONE });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && gate.error(m.text()));
  await page.goto('/');
  const refuse = async () => {
    await page.evaluate((port) => new Promise<void>((res) => { const w = new WebSocket(`ws://127.0.0.1:${port}/ws`); w.onerror = () => res(); w.onclose = () => res(); }), dead);
    await page.waitForTimeout(300);
  };
  await refuse(); // no window open: must fail
  expect(gate.failures.filter((f) => /Connection refused/i.test(f)).length, 'refusal outside the window is a failure').toBeGreaterThanOrEqual(1);
  expect(gate.allowed).toEqual([]);
  const failuresBefore = gate.failures.length;
  gate.open(); // a deliberate stop begins
  await refuse();
  gate.close(); // restarted and healthy again
  expect(gate.allowed.length, 'refusal inside the window is ignored').toBeGreaterThanOrEqual(1);
  expect(gate.failures.length, 'nothing new failed inside the window').toBe(failuresBefore);
  // a different console error inside a window still fails
  gate.open();
  gate.error('TypeError: something else broke');
  gate.close();
  expect(gate.failures).toContain('TypeError: something else broke');
  await ctx.close();
});
