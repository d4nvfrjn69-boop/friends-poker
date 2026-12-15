// Invite panel from a LAN-style address, and after a real server restart (Paul's QR r1: must-fix 2, should-fix 1 and 3).
// Starts its OWN server bound to this computer's non-loopback IPv4 address only (no test hooks, throwaway database), so the
// page origin is https://<lan-ip>:<port>, the LAN mode item 7 requires (TLS with a throwaway self-signed certificate), like a phone on the same Wi-Fi. Stops it and starts it again on the same
// database: the host has no invite text any more (only hashes are stored) and must still get the panel, a New invite
// button and a working QR. Also: the invite token leaves the address bar once a request is pending, and an approved member
// opening an old (replaced) link walks in.
import { test, expect, type Page } from '@playwright/test';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { request as httpsRequest } from 'node:https';
import { networkInterfaces } from 'node:os';
import { createServer } from 'node:net';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkInviteQrLayout, decodeRenderedQr, zbarAvailable } from './qr.ts';
import { ignoreRestartConsoleError, type StopWindow } from './restart-window.ts';
import type { WebSocket as PWWebSocket } from '@playwright/test';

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


// Since item 7 a server listening beyond loopback must use TLS. The test makes a throwaway self-signed certificate for this
// computer's LAN IP in a temp dir (deleted when the test ends); nothing is committed and the server rules are not relaxed.
function throwawayCert(ip: string): { dir: string; cert: string; key: string } {
  const dir = mkdtempSync(join(tmpdir(), 'fp-invite-tls-'));
  const cert = join(dir, 'cert.pem'), key = join(dir, 'key.pem');
  const o = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', `/CN=${ip}`, '-addext', `subjectAltName=IP:${ip}`, '-keyout', key, '-out', cert], { stdio: 'ignore' });
  if (o.status !== 0) nodeSelfSigned(ip, cert, key); // no openssl (some CI images): build the certificate with node:crypto
  return { dir, cert, key };
}

// Minimal DER writer for a self-signed X.509 v3 certificate (RSA-2048, SHA-256), used only when openssl is missing.
function nodeSelfSigned(ip: string, certPath: string, keyPath: string) {
  const tlv = (tag: number, ...parts: Buffer[]) => {
    const body = Buffer.concat(parts);
    let len: Buffer;
    if (body.length < 128) len = Buffer.from([body.length]);
    else { const b: number[] = []; for (let n = body.length; n > 0; n >>= 8) b.unshift(n & 0xff); len = Buffer.from([0x80 | b.length, ...b]); }
    return Buffer.concat([Buffer.from([tag]), len, body]);
  };
  const oid = (s: string) => {
    const p = s.split('.').map(Number);
    const out = [40 * p[0] + p[1]];
    for (const v of p.slice(2)) { const b = [v & 0x7f]; for (let n = v >> 7; n > 0; n >>= 7) b.unshift((n & 0x7f) | 0x80); out.push(...b); }
    return tlv(0x06, Buffer.from(out));
  };
  const int = (b: Buffer) => tlv(0x02, b[0] & 0x80 ? Buffer.concat([Buffer.from([0]), b]) : b);
  const utc = (d: Date) => tlv(0x17, Buffer.from(d.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z'));
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const sha256rsa = tlv(0x30, oid('1.2.840.113549.1.1.11'), tlv(0x05));
  const name = tlv(0x30, tlv(0x31, tlv(0x30, oid('2.5.4.3'), tlv(0x0c, Buffer.from(ip)))));
  const now = Date.now();
  const san = tlv(0x30, oid('2.5.29.17'), tlv(0x04, tlv(0x30, tlv(0x87, Buffer.from(ip.split('.').map(Number))))));
  const tbs = tlv(0x30,
    tlv(0xa0, int(Buffer.from([2]))),
    int(Buffer.from([0x5a, 0x1c, 0x3e])),
    sha256rsa,
    name,
    tlv(0x30, utc(new Date(now - 3600e3)), utc(new Date(now + 2 * 86400e3))),
    name,
    publicKey.export({ type: 'spki', format: 'der' }) as Buffer,
    tlv(0xa3, tlv(0x30, san)),
  );
  const sig = sign('sha256', tbs, privateKey);
  const der = tlv(0x30, tbs, sha256rsa, tlv(0x03, Buffer.from([0]), sig));
  const pem = (label: string, b: Buffer) => `-----BEGIN ${label}-----\n${b.toString('base64').replace(/(.{64})/g, '$1\n').replace(/\n$/, '')}\n-----END ${label}-----\n`;
  writeFileSync(certPath, pem('CERTIFICATE', der));
  writeFileSync(keyPath, privateKey.export({ type: 'pkcs8', format: 'pem' }) as string);
}

// Health check of our own test server, whose certificate is self-signed (only this request skips verification).
const healthOk = (host: string, port: number) =>
  new Promise<boolean>((res) => {
    const r = httpsRequest({ host, port, path: '/healthz', rejectUnauthorized: false, timeout: 5000 }, (x) => { x.resume(); res(x.statusCode === 200); });
    r.on('error', () => res(false));
    r.on('timeout', () => { r.destroy(); res(false); });
    r.end();
  });

class Srv {
  proc: ChildProcess | null = null;
  constructor(public host: string, public port: number, public db: string, public tls: { cert: string; key: string }) {}
  async start() {
    this.proc = spawn(process.execPath, ['node_modules/.bin/tsx', 'server/main.ts'], {
      env: { ...process.env, HOST: this.host, PORT: String(this.port), DB_FILE: this.db, TLS_CERT: this.tls.cert, TLS_KEY: this.tls.key, ALLOWED_HOSTS: this.host, POKER_SIGNUPS_PER_IP: '50', POKER_DAILY_PER_IP: '50', POKER_TEST_HOOKS: '' },
      stdio: 'ignore',
    });
    const end = performance.now() + 30_000;
    for (;;) {
      try {
        if (await healthOk(this.host, this.port)) return;
      } catch {}
      if (performance.now() > end) throw new Error('own server did not start');
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  async stop() {
    const p = this.proc;
    if (!p) return;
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
  const tls = throwawayCert(ip!);
  const srv = new Srv(ip!, await freePort(), db, tls);
  const origin = `https://${srv.host}:${srv.port}`;
  const errors: string[] = [];
  const bad: string[] = [];
  let HPAGE: Page | null = null;
  let win: StopWindow | null = null;
  const ignored: string[] = [];
  const hostSockets: { at: number; ws: PWWebSocket }[] = [];
  const watch = (p: Page) => {
    p.on('console', (m) => {
      if (m.type() !== 'error') return;
      const at = Date.now();
      // scoped ignore (Paul r1 on pack 0532): host page only, stop begin .. start ready + 500 ms, only our own server's refused WebSocket
      if (ignoreRestartConsoleError({ isHostPage: p === HPAGE, at, text: m.text(), win, host: srv.host, port: srv.port })) { ignored.push(m.text()); return; }
      errors.push(m.text());
    });
    p.on('websocket', (w) => { if (p === HPAGE) hostSockets.push({ at: Date.now(), ws: w }); });
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    p.on('response', (r) => r.status() >= 400 && bad.push(`${r.status()} ${new URL(r.url()).pathname}`));
  };
  await srv.start();
  try {
    const hostCtx = await browser.newContext({ viewport: IPAD, deviceScaleFactor: 1, ignoreHTTPSErrors: true });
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
    const gCtx = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 1, ignoreHTTPSErrors: true });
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
    const sCtx = await browser.newContext({ viewport: PHONE, ignoreHTTPSErrors: true });
    const St = await sCtx.newPage();
    watch(St);
    await St.goto(link1);
    await signup(St, 'Stan');
    await expect(St.getByTestId('toast-error')).toHaveAttribute('data-code', 'badInvite');
    await sCtx.close();
    await gCtx.close();

    // 5) REAL server restart on the same database
    HPAGE = H;
    win = { from: Date.now(), to: Infinity }; // stop begin
    await srv.stop();
    // QA hook (unset = 0, no change): IR_DELAY_MS keeps the server down longer, so the client's back-off retries are refused (slow restart)
    if (Number(process.env.IR_DELAY_MS || 0) > 0) await new Promise((r) => setTimeout(r, Number(process.env.IR_DELAY_MS)));
    await srv.start();
    win.to = Date.now(); // start ready
    // the page must reconnect by itself: a websocket created after the stop that is still open (not "an event after start ready",
    // which races when the client reconnects a few ms before srv.start() resolves; Paul, ev/ir-fix2-note.txt). Back-off is 600, 1,200, 2,400 ms ...
    await expect
      .poll(() => hostSockets.filter((x) => x.at >= win!.from && !x.ws.isClosed()).length, { message: 'a websocket created after the stop is open again (the host page reconnects by itself)', timeout: 15_000 })
      .toBeGreaterThan(0);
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
    const g2 = await browser.newContext({ viewport: PHONE, ignoreHTTPSErrors: true });
    const G2 = await g2.newPage();
    watch(G2);
    await G2.goto(link3);
    await signup(G2, 'Gwen');
    await expect(G2.getByTestId('pending')).toBeVisible();
    await g2.close();
    await hostCtx.close();
    expect(errors, 'console errors').toEqual([]);
    console.log(`RESTART-WINDOW ignored own-server refused-websocket console errors: ${ignored.length}`);
    // Only responses on this allow-list may be 4xx, each written as "<status> <exact path>". Anything else fails.
    // (The old filter let every 4xx on any /j/<token> path through.) The list is empty: every page and asset this test loads,
    // including the invite links, is served with a status below 400 (checked in runs of this spec).
    const EXPECTED_4XX: string[] = [];
    expect(bad.filter((b) => !EXPECTED_4XX.includes(b)), 'unexpected HTTP >= 400 (status and exact path)').toEqual([]);
  } finally {
    await srv.stop();
    rmSync(tls.dir, { recursive: true, force: true });
    for (const f of [db, db + '-wal', db + '-shm']) rmSync(f, { force: true });
  }
});
