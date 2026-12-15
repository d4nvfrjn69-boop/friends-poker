import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { readFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join, normalize, extname, resolve } from 'node:path';
import { WebSocketServer } from 'ws';
import { Store } from './db.ts';
import { GameServer } from './game.ts';
import { appendFileSync } from 'node:fs';

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '127.0.0.1';
const ROOT = resolve(process.env.WEB_ROOT ?? join(import.meta.dirname, '..', 'www'));
const DB = process.env.DB_FILE ?? join(import.meta.dirname, '..', 'data', 'poker.db');
// Comma-separated host names (no scheme). Default: loopback only. LAN play: set ALLOWED_HOSTS to the LAN name/IP.
const ALLOWED_HOSTS = new Set((process.env.ALLOWED_HOSTS ?? 'localhost,127.0.0.1,[::1]').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean));
const TEST_HOOKS = process.env.POKER_TEST_HOOKS === '1';

// Debug trace: off unless POKER_DEBUG_LOG=<file> is set (testing/diagnosis only). Every line carries the wall clock
// and a monotonic clock, so a wall-clock jump (suspend/resume, NTP step) can be told apart from a real delay.
const DEBUG_LOG = process.env.POKER_DEBUG_LOG;
const t0Mono = performance.now();
const debug = DEBUG_LOG
  ? (event: string, data: Record<string, unknown>) => {
      const line = JSON.stringify({ wall: new Date().toISOString(), mono: Math.round(performance.now() - t0Mono), event, ...data });
      try {
        appendFileSync(DEBUG_LOG, line + '\n');
      } catch {}
    }
  : null;
if (debug) {
  debug('server-start', { pid: process.pid, port: PORT });
  let lastWall = Date.now(), lastMono = performance.now();
  setInterval(() => {
    const w = Date.now(), m = performance.now();
    const skew = w - lastWall - (m - lastMono);
    if (Math.abs(skew) > 500 || m - lastMono > 2500) debug('clock-jump', { wallDeltaMs: w - lastWall, monoDeltaMs: Math.round(m - lastMono), skewMs: Math.round(skew) });
    lastWall = w;
    lastMono = m;
  }, 1000).unref();
}

let dayOffset = 0;
const store = new Store(DB);
const gs = new GameServer(store, {
  dayOffset: () => dayOffset,
  timeZone: process.env.POKER_TZ ?? 'America/Los_Angeles',
  resultMs: Number(process.env.POKER_RESULT_MS ?? 4500),
  startMs: Number(process.env.POKER_START_MS ?? 1500),
  runoutMs: Number(process.env.POKER_RUNOUT_MS ?? 1600),
  graceMs: Number(process.env.POKER_GRACE_MS ?? 45000),
  // Sit & Go blind level length: server config only (off = default 4 minutes). Shortened for tests, never from a client.
  sngLevelMs: process.env.POKER_SNG_LEVEL_MS ? Number(process.env.POKER_SNG_LEVEL_MS) : undefined,
  signupsPerIpPerDay: Number(process.env.POKER_SIGNUPS_PER_IP ?? 8),
  dailyPerIpPerDay: Number(process.env.POKER_DAILY_PER_IP ?? 5),
  log: (...a) => console.error(...a),
  debug,
});

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

async function serveFile(res: ServerResponse, file: string, cache: boolean) {
  const body = await readFile(file);
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
    'Cache-Control': cache ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  res.end(body);
}

async function handleHttp(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://x');
  if (TEST_HOOKS && url.pathname.startsWith('/__test/') && req.method === 'POST') {
    if (url.pathname === '/__test/day') {
      dayOffset = Number(url.searchParams.get('offset') ?? 0) | 0;
      res.writeHead(200).end(JSON.stringify({ today: gs.today() }));
      return;
    }
    if (url.pathname === '/__test/expire') {
      const room = gs.rooms.get(url.searchParams.get('code') ?? '');
      res.writeHead(200).end(JSON.stringify({ expired: room ? gs.expireTurn(room, url.searchParams.get('force') === '1') : false }));
      return;
    }
    if (url.pathname === '/__test/drop-sockets') {
      // simulate a network drop for every client (phones losing signal, backgrounded Safari): the server closes all sockets
      const n = gs.conns.size;
      for (const c of [...gs.conns]) c.close();
      res.writeHead(200).end(JSON.stringify({ dropped: n }));
      return;
    }
    if (url.pathname === '/__test/room-conns') {
      const room = gs.rooms.get(url.searchParams.get('id') ?? '');
      res.writeHead(200).end(JSON.stringify({ count: room ? room.conns.size : 0, players: room ? [...room.conns].map((c) => c.playerId) : [] }));
      return;
    }
    if (url.pathname === '/__test/chips') {
      res.writeHead(200).end(JSON.stringify(gs.wallet.audit()));
      return;
    }
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405).end();
    return;
  }
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
    return;
  }
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain' }).end('Bad request');
    return;
  }
  const rel = normalize(pathname).replace(/^([/\\])+/, '');
  const file = resolve(ROOT, rel);
  if (!file.startsWith(ROOT)) {
    res.writeHead(400).end();
    return;
  }
  try {
    const st = await stat(file);
    if (st.isFile()) return await serveFile(res, file, rel.startsWith('assets/'));
  } catch {}
  // SPA routes
  if (/^\/(shop|avatar|privacy|terms|refunds)\/?$/.test(url.pathname) || url.pathname === '/' || /^\/t\/[A-Z0-9]{16}\/?$/.test(url.pathname) || /^\/j\/[A-Za-z0-9_-]{22}\/?$/.test(url.pathname)) {
    try {
      return await serveFile(res, join(ROOT, 'index.html'), false);
    } catch {
      res.writeHead(500).end('Client not built. Run: npm start');
      return;
    }
  }
  res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain' }).end('Not found');
}

// LAN mode (listening beyond loopback) must use TLS: set TLS_CERT and TLS_KEY (e.g. a local mkcert certificate). Fail closed otherwise.
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);
const TLS_CERT = process.env.TLS_CERT, TLS_KEY = process.env.TLS_KEY;
if (!LOOPBACK.has(HOST) && !(TLS_CERT && TLS_KEY)) {
  console.error('Refusing to listen on ' + HOST + ' without TLS. Set TLS_CERT and TLS_KEY for LAN mode.');
  process.exit(1);
}
// Security headers go on every response (static files, SPA routes, /healthz, 400, 404, 405, 500) before any routing, so an error
// response is protected the same way as a page. writeHead() keeps headers set earlier, unless it names the same header itself.
const handler = (req: IncomingMessage, res: ServerResponse) => {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  handleHttp(req, res).catch((e) => {
    console.error(e);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
};
const server = TLS_CERT && TLS_KEY ? createHttpsServer({ cert: readFileSync(TLS_CERT), key: readFileSync(TLS_KEY) }, handler) : createServer(handler);

const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const origin = req.headers.origin;
  if (url.pathname !== '/ws') return socket.destroy();
  // Host allowlist: the Host header must be a known host (stops DNS rebinding), and a browser Origin must match it.
  const hostHeader = String(req.headers.host ?? '').toLowerCase();
  if (!ALLOWED_HOSTS.has(hostHeader.replace(/:\d+$/, '')) && !ALLOWED_HOSTS.has(hostHeader)) return socket.destroy();
  if (origin) {
    try {
      if (new URL(origin).host.toLowerCase() !== hostHeader) return socket.destroy();
    } catch {
      return socket.destroy();
    }
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    const ip = req.socket.remoteAddress ?? '?';
    const conn = gs.connect(
      ip,
      (m) => {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
      },
      () => ws.close(),
    );
    let alive = true;
    ws.on('pong', () => (alive = true));
    const hb = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, 20000);
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      gs.receive(conn, data.toString());
    });
    ws.on('close', () => {
      clearInterval(hb);
      gs.disconnect(conn);
    });
    ws.on('error', () => {});
  });
});

// Daily backups (one copy per day in data/backups/, never deleted automatically).
const doBackup = () => {
  try {
    const f = store.backup(gs.today());
    if (f) console.log('backup written', f);
  } catch (e) {
    console.error('backup failed', e);
  }
};
doBackup();
setInterval(doBackup, 3600000).unref();

server.listen(PORT, HOST, () => {
  console.log(`Play-money poker running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}  (play money only, no cash value)`);
  if (TEST_HOOKS) console.log('TEST HOOKS ENABLED (testing only)');
});

const stop = () => {
  gs.shutdown();
  server.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
