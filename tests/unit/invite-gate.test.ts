// Invite gate (private Railway test, Dec 16 2026): no code = no page, no API, no socket; wrong code refused and rate-limited;
// right code -> HttpOnly cookie -> app + socket. Fail closed: production / proxy mode without INVITE_CODE refuses to start.
import { describe, it, expect, afterEach } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import WebSocket from 'ws';
import { inviteConfigFromEnv, inviteToken, INVITE_COOKIE } from '../../server/invite.ts';

const CODE = 'unit-test-invite-code-123';
const procs: ChildProcess[] = [];
// tsx's CLI runs the real server as a child process and relays only SIGINT/SIGTERM to it, so
// p.kill('SIGKILL') killed the CLI and left the server (and its esbuild service) running as an orphan.
// Each server is started as its own process-group leader (detached) and stopped by signalling that
// group, the same "clean up after each test" idea as the afterEach context close in 7babd2c.
function stopSpawned(p: ChildProcess) {
  if (typeof p.pid !== 'number') return; // never started: nothing of ours to stop
  try { process.kill(-p.pid, 'SIGKILL'); } catch { try { p.kill('SIGKILL'); } catch {} }
}
afterEach(() => { for (const p of procs.splice(0)) stopSpawned(p); });
const freePort = () => new Promise<number>((res) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as any).port; s.close(() => res(p)); }); });

async function start(env: Record<string, string>) {
  const port = await freePort();
  const dir = mkdtempSync(join(tmpdir(), 'fp-invite-'));
  const web = join(dir, 'web');
  mkdirSync(web); mkdirSync(join(web, 'assets'));
  writeFileSync(join(web, 'index.html'), '<!doctype html><title>APPFIXTURE</title>');
  writeFileSync(join(web, 'assets', 'app.js'), 'APPFIXTURE');
  // start from the runner's env minus every gate-related setting, then apply only what this case sets
  const base: Record<string, string | undefined> = { ...process.env };
  for (const k of ['NODE_ENV', 'INVITE_CODE', 'TRUST_PROXY_TLS', 'ALLOWED_HOSTS', 'POKER_TEST_HOOKS', 'REQUIRE_INVITE']) delete base[k];
  const p = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'server/main.ts'], {
    env: { ...base, PORT: String(port), DB_FILE: join(dir, 'poker.db'), HOST: '127.0.0.1', WEB_ROOT: web, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true, // own process group, so stopSpawned can stop the CLI and the server child together
  });
  procs.push(p);
  let log = '';
  p.stdout!.on('data', (d) => (log += d));
  p.stderr!.on('data', (d) => (log += d));
  const end = performance.now() + 20000;
  while (performance.now() < end) {
    if (p.exitCode !== null) return { port, started: false, code: p.exitCode, log: () => log };
    try { const r = await fetch('http://127.0.0.1:' + port + '/healthz', { headers: env.TRUST_PROXY_TLS ? { 'x-forwarded-proto': 'https' } : {} }); if (r.ok) return { port, started: true, code: null, log: () => log }; } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  return { port, started: false, code: p.exitCode, log: () => log };
}

function http(port: number, path: string, opts: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
  return new Promise<{ status: number; headers: Record<string, any>; body: string }>((res, rej) => {
    const req = request({ host: '127.0.0.1', port, path, method: opts.method ?? 'GET', headers: opts.headers ?? {} }, (r) => {
      let b = ''; r.on('data', (d) => (b += d)); r.on('end', () => res({ status: r.statusCode ?? 0, headers: r.headers, body: b }));
    });
    req.on('error', rej);
    req.end(opts.body);
  });
}
const form = (code: string) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code }).toString() });

function ws(port: number, headers: Record<string, string>) {
  return new Promise<string>((res) => {
    const s = new WebSocket('ws://127.0.0.1:' + port + '/ws', { headers });
    const done = (v: string) => { try { s.terminate(); } catch {} res(v); };
    s.on('open', () => done('open'));
    s.on('unexpected-response', (_q, r) => done('refused ' + r.statusCode));
    s.on('error', () => done('refused'));
    setTimeout(() => done('timeout'), 8000);
  });
}

describe('invite config (fail closed)', () => {
  it('gate off only when no code and not production; required in production / proxy mode; short code refused', () => {
    expect(inviteConfigFromEnv({}, false).code).toBeNull();
    expect(inviteConfigFromEnv({ INVITE_CODE: CODE }, false).code).toBe(CODE);
    expect(() => inviteConfigFromEnv({ NODE_ENV: 'production' }, true)).toThrow(/required/);
    expect(() => inviteConfigFromEnv({ TRUST_PROXY_TLS: '1' }, true)).toThrow(/required/);
    expect(() => inviteConfigFromEnv({ NODE_ENV: 'production', INVITE_CODE: '' }, true)).toThrow(/required/);
    expect(() => inviteConfigFromEnv({ INVITE_CODE: 'short' }, false)).toThrow(/at least/);
  });
});

describe('invite gate over HTTP and WebSocket', () => {
  it('refuses pages, assets and the socket without the code; wrong code 403; right code sets an HttpOnly cookie that lets you in', async () => {
    const s = await start({ INVITE_CODE: CODE });
    expect(s.started, s.log()).toBe(true);
    for (const path of ['/', '/assets/app.js', '/shop', '/index.html', '/nope']) {
      const r = await http(s.port, path);
      expect(r.status, path).toBe(401);
      expect(r.body).not.toContain('APPFIXTURE');
      expect(r.body).toContain('Invite code');
    }
    expect((await http(s.port, '/healthz')).status).toBe(200);
    expect(await ws(s.port, {})).toBe('refused 401');
    expect(await ws(s.port, { cookie: INVITE_COOKIE + '=wrong' })).toBe('refused 401');
    expect((await http(s.port, '/', { headers: { cookie: INVITE_COOKIE + '=' + inviteToken('another-code-123456') } })).status).toBe(401);

    const bad = await http(s.port, '/__invite', form('not-the-code-0000'));
    expect(bad.status).toBe(403);
    expect(bad.headers['set-cookie']).toBeUndefined();
    expect((await http(s.port, '/__invite')).status).toBe(405);

    const ok = await http(s.port, '/__invite', form(CODE));
    expect(ok.status).toBe(303);
    const sc = String(ok.headers['set-cookie']);
    expect(sc).toMatch(/HttpOnly/);
    expect(sc).toMatch(/SameSite=Lax/);
    expect(sc).not.toContain(CODE);
    const cookie = sc.split(';')[0];
    const page = await http(s.port, '/', { headers: { cookie } });
    expect(page.status).toBe(200);
    expect(page.body).toContain('APPFIXTURE');
    expect((await http(s.port, '/assets/app.js', { headers: { cookie } })).status).toBe(200);
    expect(await ws(s.port, { cookie })).toBe('open');
  }, 40000);

  it('rate-limits guesses per IP: after 5 tries even the right code gets 429', async () => {
    const s = await start({ INVITE_CODE: CODE });
    expect(s.started, s.log()).toBe(true);
    for (let i = 0; i < 5; i++) expect((await http(s.port, '/__invite', form('wrong-guess-' + i + '-xxxx'))).status).toBe(403);
    const r = await http(s.port, '/__invite', form(CODE));
    expect(r.status).toBe(429);
    expect(r.headers['set-cookie']).toBeUndefined();
  }, 40000);

  it('oversized form body is refused without setting a cookie', async () => {
    const s = await start({ INVITE_CODE: CODE });
    expect(s.started, s.log()).toBe(true);
    const r = await http(s.port, '/__invite', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'code=' + CODE + '&pad=' + 'x'.repeat(5000) }).catch(() => ({ status: 0, headers: {} as any, body: '' }));
    expect([0, 403]).toContain(r.status);
    expect(r.headers['set-cookie']).toBeUndefined();
  }, 40000);
});

describe('startup fails closed', () => {
  it('production without INVITE_CODE exits', async () => {
    const s = await start({ NODE_ENV: 'production' });
    expect(s.started).toBe(false);
    expect(s.log()).toMatch(/INVITE_CODE is required/);
  }, 30000);
  it('proxy mode needs ALLOWED_HOSTS and INVITE_CODE; test hooks refused in production', async () => {
    const a = await start({ TRUST_PROXY_TLS: '1', HOST: '0.0.0.0', INVITE_CODE: CODE });
    expect(a.started).toBe(false);
    expect(a.log()).toMatch(/ALLOWED_HOSTS/);
    const b = await start({ TRUST_PROXY_TLS: '1', HOST: '0.0.0.0', ALLOWED_HOSTS: 'felt.example' });
    expect(b.started).toBe(false);
    expect(b.log()).toMatch(/INVITE_CODE is required/);
    const c = await start({ NODE_ENV: 'production', INVITE_CODE: CODE, POKER_TEST_HOOKS: '1' });
    expect(c.started).toBe(false);
    expect(c.log()).toMatch(/tests only/);
    const d = await start({ HOST: '0.0.0.0', INVITE_CODE: CODE });
    expect(d.started).toBe(false);
    expect(d.log()).toMatch(/without TLS/);
  }, 60000);
  it('proxy mode: binds 0.0.0.0, plain-http requests refused, https via proxy + cookie works, Secure cookie', async () => {
    const s = await start({ TRUST_PROXY_TLS: '1', HOST: '0.0.0.0', ALLOWED_HOSTS: '127.0.0.1', INVITE_CODE: CODE, NODE_ENV: 'production' });
    expect(s.started, s.log()).toBe(true);
    expect((await http(s.port, '/')).status).toBe(403);
    const xf = { 'x-forwarded-proto': 'https', 'x-forwarded-for': '6.6.6.6, 203.0.113.9' };
    expect((await http(s.port, '/', { headers: xf })).status).toBe(401);
    const ok = await http(s.port, '/__invite', { ...form(CODE), headers: { ...form(CODE).headers, ...xf } });
    expect(ok.status).toBe(303);
    expect(String(ok.headers['set-cookie'])).toMatch(/; Secure/);
    const cookie = String(ok.headers['set-cookie']).split(';')[0];
    expect((await http(s.port, '/', { headers: { ...xf, cookie } })).status).toBe(200);
    expect(await ws(s.port, { cookie })).toBe('refused');
    expect(await ws(s.port, { ...xf, cookie })).toBe('open');
  }, 40000);
});
