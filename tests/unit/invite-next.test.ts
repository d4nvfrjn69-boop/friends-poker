// Return path after the invite code (Dec 16 2026): a table invite link must survive the code form, and open-redirect
// payloads must fall back to '/'. Server-side validation only.
import { describe, it, expect, afterEach } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { safeNext } from '../../server/invite.ts';

const LINK = '/j/abcdefghijklmnopqrstuv';

describe('safeNext', () => {
  it('keeps same-origin relative paths, including table invite links and query strings', () => {
    for (const p of ['/', LINK, '/t/ABCDEFGHJKLMNPQR', '/shop', '/shop?x=1', '/privacy/', '/j/abcdefghijklmnopqrstuv?ref=a']) expect(safeNext(p), p).toBe(p);
  });
  const bad: [string, unknown][] = [
    ['protocol-relative', '//evil.example/x'],
    ['protocol-relative deeper', '///evil.example'],
    ['inside //', '/j/..//evil.example'],
    ['backslash', '/\\evil.example'],
    ['backslash slash', '/\\/evil.example'],
    ['encoded backslash', '/%5cevil.example'],
    ['encoded slashes', '/%2f%2fevil.example'],
    ['encoded slash once', '/%2fevil.example//x'],
    ['scheme', 'https://evil.example'],
    ['scheme in path', '/https://evil.example'],
    ['javascript', 'javascript:alert(1)'],
    ['javascript path', '/javascript:alert(1)'],
    ['no leading slash', 'j/abc'],
    ['tab', '/\t/evil.example'],
    ['newline', '/\n/evil.example'],
    ['CR', '/\r/evil.example'],
    ['space', '/ /evil.example'],
    ['encoded tab then slashes', '/%09//evil.example'],
    ['bad escape', '/%E0%A4%A'],
    ['empty', ''],
    ['too long', '/' + 'a'.repeat(600)],
    ['not a string', null],
    ['number', 5],
    ['invite endpoint', '/__invite'],
  ];
  it('refuses open-redirect payloads and anything that is not a plain relative path (falls back to /)', () => {
    for (const [name, p] of bad) expect(safeNext(p), name).toBe('/');
  });
});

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

async function start() {
  const port = await freePort();
  const dir = mkdtempSync(join(tmpdir(), 'fp-next-'));
  const web = join(dir, 'web');
  mkdirSync(web);
  writeFileSync(join(web, 'index.html'), '<!doctype html><title>APPFIXTURE</title>');
  const base: Record<string, string | undefined> = { ...process.env };
  for (const k of ['NODE_ENV', 'TRUST_PROXY_TLS', 'ALLOWED_HOSTS', 'POKER_TEST_HOOKS', 'REQUIRE_INVITE']) delete base[k];
  const p = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'server/main.ts'], {
    env: { ...base, INVITE_CODE: CODE, PORT: String(port), DB_FILE: join(dir, 'poker.db'), HOST: '127.0.0.1', WEB_ROOT: web },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true, // own process group, so stopSpawned can stop the CLI and the server child together
  });
  procs.push(p);
  const end = performance.now() + 20000;
  while (performance.now() < end) {
    try { if ((await fetch('http://127.0.0.1:' + port + '/healthz')).ok) return port; } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('server did not start');
}
function http(port: number, path: string, opts: { method?: string; body?: string } = {}) {
  return new Promise<{ status: number; headers: Record<string, any>; body: string }>((res, rej) => {
    const req = request({ host: '127.0.0.1', port, path, method: opts.method ?? 'GET', headers: opts.body ? { 'content-type': 'application/x-www-form-urlencoded' } : {} }, (r) => {
      let b = ''; r.on('data', (d) => (b += d)); r.on('end', () => res({ status: r.statusCode ?? 0, headers: r.headers, body: b }));
    });
    req.on('error', rej);
    req.end(opts.body);
  });
}
const hidden = (body: string) => /<input type="hidden" name="next" value="([^"]*)">/.exec(body)?.[1] ?? null;

describe('invite form returns to the page originally asked for', () => {
  it('table link: 401 page carries the link, right code -> 303 back to the link', async () => {
    const port = await start();
    const page = await http(port, LINK);
    expect(page.status).toBe(401);
    expect(hidden(page.body)).toBe(LINK);
    const ok = await http(port, '/__invite', { method: 'POST', body: new URLSearchParams({ code: CODE, next: LINK }).toString() });
    expect(ok.status).toBe(303);
    expect(ok.headers.location).toBe(LINK);
    expect(String(ok.headers['set-cookie'])).toMatch(/HttpOnly/);
  });
  it('wrong code keeps the link in the form for the next try', async () => {
    const port = await start();
    const bad = await http(port, '/__invite', { method: 'POST', body: new URLSearchParams({ code: 'wrong-code-000000', next: LINK }).toString() });
    expect(bad.status).toBe(403);
    expect(hidden(bad.body)).toBe(LINK);
  });
  it('open-redirect payloads in next -> 303 to / ; a hostile request path is not echoed into the form', async () => {
    const port = await start();
    for (const n of ['//evil.example', '/\\evil.example', 'https://evil.example', '/%2f%2fevil.example', '/\t/evil.example']) {
      const r = await http(port, '/__invite', { method: 'POST', body: new URLSearchParams({ code: CODE, next: n }).toString() });
      expect(r.status, JSON.stringify(n)).toBe(303);
      expect(r.headers.location, JSON.stringify(n)).toBe('/');
    }
    const p = await http(port, '//evil.example/x');
    expect(hidden(p.body)).toBeNull();
    expect(p.body).not.toContain('evil.example');
  });
  it('plain / has no hidden field and still returns to /', async () => {
    const port = await start();
    expect(hidden((await http(port, '/')).body)).toBeNull();
    const ok = await http(port, '/__invite', { method: 'POST', body: new URLSearchParams({ code: CODE }).toString() });
    expect(ok.headers.location).toBe('/');
  });
});
