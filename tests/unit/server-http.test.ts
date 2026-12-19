// Item 7 lows, automated HTTP/WS checks: malformed URL 400, CSP connect-src 'self', Host allowlist, Origin must equal Host,
// LAN bind without TLS refuses to start, and the server still starts on loopback (as e2e / CI do).
import { describe, it, expect, afterEach } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import WebSocket from 'ws';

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

// Kept for reference (superseded by PORT=0 below): picking a free port, closing it and then letting the server bind it
// left a gap in which another process could take the port (gate 50328106954, gate 11: EADDRINUSE 127.0.0.1:46205).

async function start(env: Record<string, string>) {
  // PORT=0: the server itself binds an OS-assigned free port and prints it once listening (no pick-then-bind gap).
  const dir = mkdtempSync(join(tmpdir(), 'fp-http-'));
  // Own static dir, so the test does not depend on whether www/ has been built yet (CI runs unit tests before the build).
  const web = env.WEB_ROOT ?? join(dir, 'web');
  if (!env.WEB_ROOT) { mkdirSync(web); writeFileSync(join(web, 'index.html'), '<!doctype html><title>fixture</title>'); }
  const p = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'server/main.ts'], {
    env: { ...process.env, PORT: '0', DB_FILE: join(dir, 'poker.db'), HOST: '127.0.0.1', WEB_ROOT: web, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true, // own process group, so stopSpawned can stop the CLI and the server child together
  });
  procs.push(p);
  let log = '';
  p.stdout!.on('data', (d) => (log += d));
  p.stderr!.on('data', (d) => (log += d));
  const exit = new Promise<number | null>((res) => p.on('exit', (c) => res(c)));
  const end = performance.now() + 20000;
  while (performance.now() < end) {
    if (p.exitCode !== null) return { port: 0, started: false, exit: await exit, log: () => log };
    const m = /running at http:\/\/[^:]+:(\d+)/.exec(log);
    const port = m ? Number(m[1]) : 0;
    // Fail closed: no reported port means not started.
    if (port > 0) {
      try { const r = await fetch(`http://127.0.0.1:${port}/healthz`); if (r.ok) return { port, started: true, exit, log: () => log }; } catch {}
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return { port: 0, started: false, exit, log: () => log };
}

function rawGet(port: number, path: string, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; headers: Record<string, any> }>((res, rej) => {
    const req = request({ host: '127.0.0.1', port, path, headers }, (r) => { r.resume(); res({ status: r.statusCode ?? 0, headers: r.headers }); });
    req.on('error', rej);
    req.end();
  });
}

function wsResult(port: number, headers: Record<string, string>) {
  return new Promise<string>((res) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers });
    const done = (s: string) => { try { ws.terminate(); } catch {} res(s); };
    ws.on('open', () => done('open'));
    ws.on('error', () => done('refused'));
    ws.on('unexpected-response', () => done('refused'));
    setTimeout(() => done('timeout'), 8000);
  });
}

describe('server HTTP/WS hardening', () => {
  it('starts on loopback without TLS, returns 400 for a malformed URL, and sends CSP connect-src \'self\'', async () => {
    const s = await start({});
    expect(s.started, s.log()).toBe(true);
    expect((await rawGet(s.port, '/%E0%A4%A')).status).toBe(400);
    expect((await rawGet(s.port, '/%ZZ')).status).toBe(400);
    expect((await rawGet(s.port, '/healthz')).status).toBe(200);
    const csp = String((await rawGet(s.port, '/')).headers['content-security-policy'] ?? '');
    expect(csp).toMatch(/connect-src 'self'(;|$)/);
    expect(csp).not.toMatch(/connect-src[^;]*\b(ws|wss):/);
    // error responses carry the same CSP: 404 (unknown path) and 500 (SPA route whose index.html is missing)
    const nf = await rawGet(s.port, '/no-such-file.txt');
    expect(nf.status).toBe(404);
    expect(String(nf.headers['content-security-policy'] ?? '')).toMatch(/connect-src 'self'(;|$)/);
    const empty = mkdtempSync(join(tmpdir(), 'fp-http-empty-'));
    const e = await start({ WEB_ROOT: empty });
    expect(e.started, e.log()).toBe(true);
    const err = await rawGet(e.port, '/');
    expect(err.status).toBe(500);
    expect(String(err.headers['content-security-policy'] ?? '')).toMatch(/connect-src 'self'(;|$)/);
  }, 40000);

  it('websocket: allowed Host opens, Host outside the allowlist is refused, Origin different from Host is refused', async () => {
    const s = await start({});
    expect(s.started, s.log()).toBe(true);
    expect(await wsResult(s.port, {})).toBe('open');
    expect(await wsResult(s.port, { Origin: `http://127.0.0.1:${s.port}` })).toBe('open');
    expect(await wsResult(s.port, { Host: 'evil.example' })).toBe('refused');
    expect(await wsResult(s.port, { Host: `evil.example:${s.port}` })).toBe('refused');
    expect(await wsResult(s.port, { Origin: 'http://evil.example' })).toBe('refused');
    expect(await wsResult(s.port, { Origin: `http://localhost:${s.port + 1}` })).toBe('refused');
  }, 40000);

  it('ALLOWED_HOSTS adds a LAN name to the allowlist', async () => {
    const s = await start({ ALLOWED_HOSTS: 'localhost,127.0.0.1,poker.lan' });
    expect(s.started, s.log()).toBe(true);
    expect(await wsResult(s.port, { Host: `poker.lan:${s.port}`, Origin: `http://poker.lan:${s.port}` })).toBe('open');
    expect(await wsResult(s.port, { Host: 'other.lan' })).toBe('refused');
  }, 40000);

  it('refuses to listen beyond loopback without TLS', async () => {
    const s = await start({ HOST: '0.0.0.0' });
    expect(s.started).toBe(false);
    expect(await s.exit).toBe(1);
    expect(s.log()).toMatch(/without TLS/);
  }, 40000);
});

describe('unparseable request target (felt-batch a1ac5d5: GET // threw ERR_INVALID_URL and killed the server)', () => {
  it('answers 400 for //, ///, //[ and an unparseable absolute target, and keeps serving', async () => {
    const s = await start({});
    expect(s.started, s.log()).toBe(true);
    for (const p of ['//', '///', '//[', 'http://[']) {
      const r = await rawGet(s.port, p);
      expect(r.status, p).toBe(400);
      expect(String(r.headers['content-security-policy'] ?? ''), p).toMatch(/connect-src 'self'(;|$)/);
    }
    // still up, and normal routes still work
    expect((await rawGet(s.port, '/healthz')).status).toBe(200);
    expect((await rawGet(s.port, '/')).status).toBe(200);
    expect((await rawGet(s.port, '//evil.example/x')).status).not.toBe(500);
  }, 40000);

  it('drops a WebSocket upgrade with an unparseable target and keeps serving', async () => {
    const s = await start({});
    expect(s.started, s.log()).toBe(true);
    const closed = await new Promise<string>((res) => {
      const req = request({ host: '127.0.0.1', port: s.port, path: '//', headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==' } });
      req.on('upgrade', (_r, sock) => { sock.destroy(); res('upgraded'); });
      req.on('response', (r) => res('response ' + r.statusCode));
      req.on('error', () => res('closed'));
      req.on('close', () => res('closed'));
      req.end();
      setTimeout(() => res('timeout'), 8000);
    });
    expect(closed).not.toBe('upgraded');
    expect((await rawGet(s.port, '/healthz')).status).toBe(200);
  }, 40000);
});
