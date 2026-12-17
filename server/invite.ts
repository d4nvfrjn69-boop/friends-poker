// Invite gate: a private test deployment only lets in people who know the invite code (server-side, Dec 16 2026).
// Config comes from env only (never from a client):
//   INVITE_CODE      the shared code. Required when REQUIRE_INVITE is on; when set, the gate is always on.
//   REQUIRE_INVITE   on when NODE_ENV=production or TRUST_PROXY_TLS=1: then a missing/short INVITE_CODE refuses to start.
// Flow: any page/API/ws without a valid cookie gets 401 + a small entry form (no app content). POST /__invite with the
// right code sets an HttpOnly cookie holding HMAC(code, label), so no session store is needed and changing the code
// logs everyone out. Wrong guesses are rate-limited per client IP and globally. All comparisons are constant-time.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { KeyedLimiter, Bucket } from './ratelimit.ts';

export const INVITE_COOKIE = 'felt_invite';
export const INVITE_PATH = '/__invite';
const LABEL = 'felt-invite-v1';
const MIN_CODE_LEN = 12;
const MAX_BODY = 1024;
const COOKIE_MAX_AGE_S = 30 * 24 * 3600;

export interface InviteConfig {
  code: string | null; // null = gate off (local dev / LAN without INVITE_CODE)
  secureCookie: boolean;
  perIpFails: { capacity: number; perSecond: number };
  globalFails: { capacity: number; perSecond: number };
}

/** Reads env. Throws (caller exits) when the gate is required but the code is missing or too short: fail closed. */
export function inviteConfigFromEnv(env: NodeJS.ProcessEnv, secureCookie: boolean): InviteConfig {
  const raw = env.INVITE_CODE;
  const required = env.NODE_ENV === 'production' || env.TRUST_PROXY_TLS === '1' || env.REQUIRE_INVITE === '1';
  const code = typeof raw === 'string' && raw.length > 0 ? raw : null;
  if (code !== null && code.length < MIN_CODE_LEN) throw new Error('INVITE_CODE must be at least ' + MIN_CODE_LEN + ' characters.');
  if (required && code === null) throw new Error('INVITE_CODE is required (production / behind a proxy). Refusing to start.');
  return {
    code,
    secureCookie,
    perIpFails: { capacity: Number(env.INVITE_FAILS_PER_IP ?? 5), perSecond: 5 / 900 }, // 5 tries, then 1 per 3 min
    globalFails: { capacity: 50, perSecond: 50 / 3600 }, // whole server: 50 wrong tries/hour
  };
}

export function inviteToken(code: string): string {
  return createHmac('sha256', code).update(LABEL).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const x = createHmac('sha256', LABEL).update(a).digest();
  const y = createHmac('sha256', LABEL).update(b).digest();
  return timingSafeEqual(x, y) && a.length === b.length;
}

function cookieValue(req: IncomingMessage): string | null {
  const h = req.headers.cookie;
  if (typeof h !== 'string') return null;
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === INVITE_COOKIE) return part.slice(i + 1).trim();
  }
  return null;
}

const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

/**
 * Where to go after the right code: only a same-origin relative path. It must start with exactly one '/', and must not
 * contain '//', a backslash (raw or %5c), a scheme or a host, whitespace or control characters. Checked raw and after one
 * decode. Anything else -> '/'. (Open redirect guard, validated on the server.)
 */
export function safeNext(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 512) return '/';
  const ok = (v: string) =>
    v.startsWith('/') && !v.startsWith('//') && !v.includes('//') && !v.includes('\\') && !v.includes(':') &&
    !/[\s\u0000-\u001f\u007f]/.test(v) && !v.includes('\\');
  if (!ok(raw)) return '/';
  let dec: string;
  try {
    dec = decodeURIComponent(raw);
  } catch {
    return '/';
  }
  if (!ok(dec) || /%5c/i.test(raw)) return '/';
  if (raw === INVITE_PATH || raw.startsWith(INVITE_PATH + '?')) return '/';
  return raw;
}

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function entryPage(res: ServerResponse, status: number, msg: string, next = '/') {
  const body =
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>The Felt - invite only</title><style>body{font:16px system-ui,sans-serif;background:#0b1410;color:#eee;display:grid;place-items:center;min-height:100vh;margin:0}' +
    'form{display:grid;gap:12px;padding:24px;max-width:320px}input,button{font:inherit;padding:12px;border-radius:8px;border:1px solid #476}button{background:#1d6b4a;color:#fff}' +
    'p{margin:0}.e{color:#f99}</style></head><body><form method="post" action="' + INVITE_PATH + '">' + (next !== '/' ? '<input type="hidden" name="next" value="' + esc(next) + '">' : '') + '<p>The Felt is invite only (play money).</p>' +
    (msg ? '<p class="e" role="alert">' + msg + '</p>' : '') +
    '<label for="c">Invite code</label><input id="c" name="code" type="password" autocomplete="current-password" required maxlength="200">' +
    '<button type="submit">Enter</button></form></body></html>';
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': PAGE_CSP, 'Cache-Control': 'no-store' });
  res.end(body);
}

export class InviteGate {
  private token: string | null;
  private perIp: KeyedLimiter;
  private global: Bucket;
  constructor(private cfg: InviteConfig) {
    this.token = cfg.code === null ? null : inviteToken(cfg.code);
    this.perIp = new KeyedLimiter(cfg.perIpFails.capacity, cfg.perIpFails.perSecond);
    this.global = new Bucket(cfg.globalFails.capacity, cfg.globalFails.perSecond);
  }
  get enabled() {
    return this.token !== null;
  }
  /** True when the request carries a valid invite cookie (or the gate is off). */
  allowed(req: IncomingMessage): boolean {
    if (this.token === null) return true;
    const v = cookieValue(req);
    return v !== null && safeEqual(v, this.token);
  }
  /**
   * HTTP gate. Returns true when the request was answered here (entry page, code check); false means "carry on".
   * /healthz stays open (plain "ok", no app content) so the host's health check works.
   */
  async handle(req: IncomingMessage, res: ServerResponse, pathname: string, ip: string): Promise<boolean> {
    if (this.token === null) return false;
    if (pathname === '/healthz') return false;
    if (pathname === INVITE_PATH) {
      if (req.method !== 'POST') return entryPage(res, 405, ''), true;
      const body = await readBody(req);
      const form = body === null ? null : new URLSearchParams(body);
      const code = form === null ? null : form.get('code');
      const next = safeNext(form === null ? null : form.get('next'));
      if (!this.perIp.take(ip) || !this.global.take()) {
        // every try spends one token (right or wrong); a try over the limit is not checked at all
        entryPage(res, 429, 'Too many tries. Wait a few minutes.', next);
        return true;
      }
      if (code !== null && this.cfg.code !== null && safeEqual(code, this.cfg.code)) {
        res.writeHead(303, {
          Location: next,
          'Cache-Control': 'no-store',
          'Set-Cookie': INVITE_COOKIE + '=' + this.token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + COOKIE_MAX_AGE_S + (this.cfg.secureCookie ? '; Secure' : ''),
        });
        res.end();
        return true;
      }
      entryPage(res, 403, 'That code is not right.', next);
      return true;
    }
    if (this.allowed(req)) return false;
    entryPage(res, 401, '', safeNext(req.url ?? '/'));
    return true;
  }
}

function readBody(req: IncomingMessage): Promise<string | null> {
  return new Promise((resolve) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        resolve(null);
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(size > MAX_BODY ? null : Buffer.concat(chunks).toString('utf8')));
    req.on('error', () => resolve(null));
  });
}

/** Client IP: socket address, or (only when TRUST_PROXY_TLS=1) the last X-Forwarded-For hop the proxy appended. */
export function clientIp(req: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const xff = req.headers['x-forwarded-for'];
    const s = Array.isArray(xff) ? xff.join(',') : xff;
    if (typeof s === 'string') {
      const last = s.split(',').map((x) => x.trim()).filter(Boolean).pop();
      if (last) return last;
    }
  }
  return req.socket.remoteAddress ?? '?';
}
