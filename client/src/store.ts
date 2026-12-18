// Client state + WebSocket connection with automatic reconnect (incl. iOS Safari
// backgrounding: we reconnect on visibilitychange/pageshow/online).
import { useEffect, useState } from 'preact/hooks';
import { toHex } from '../../shared/fairness.ts';
import { isQuickChatId, QUICK_CHAT_SHOW_MS } from '../../shared/quickchat.ts';

export const TOKEN_KEY = 'fp.session';
export const AGE_KEY = "fp.age18"; // value is only the string "yes" (one tap)
export const MUTE_KEY = 'fp.muted';

export type Route =
  | { name: 'home' }
  | { name: 'table'; id: string }
  | { name: 'invite'; token: string }
  | { name: 'shop' }
  | { name: 'avatar' }
  | { name: 'legal'; page: 'privacy' | 'terms' | 'refunds' };

export function parseRoute(path: string): Route {
  let m = path.match(/^\/t\/([A-Z2-9]{16})\/?$/);
  if (m) return { name: 'table', id: m[1] };
  m = path.match(/^\/j\/([A-Za-z0-9_-]{22})\/?$/);
  if (m) return { name: 'invite', token: m[1] };
  if (path === '/shop') return { name: 'shop' };
  if (path === '/avatar') return { name: 'avatar' };
  if (path === '/privacy' || path === '/terms' || path === '/refunds') return { name: 'legal', page: path.slice(1) as any };
  return { name: 'home' };
}

export interface ChatItem {
  id: number;
  playerId: string;
  name: string;
  text: string;
  ts: number;
  host?: boolean;
}

export interface Emote {
  id: string;
  seat: number;
  item: string;
  at: number;
}

export interface QuickChat {
  uid: string;
  seat: number;
  id: string;
  at: number;
  playerId: string;
}

export interface State {
  conn: 'connecting' | 'open' | 'closed';
  route: Route;
  me: any | null;
  table: any | null;
  tableAt: number;
  tableFresh: boolean; // the table view that is showing was the first one after a (re)connect: not a live change (no one-shot animations for it)
  chat: ChatItem[];
  blocks: string[];
  muted: string[];
  pending: { id: string; name: string } | null;
  notice: { code: string; amount?: number; at: number } | null;
  error: { code: string; at: number } | null;
  review: any | null;
  history: { name: string; text: string; count: number } | null;
  emotes: Emote[];
  emotesSeen: number; // test hook: how many emotes this client received (not muted/blocked); never goes down
  lastEmote: string | null; // test hook: item id of the last received emote
  quickChats: QuickChat[];
  cart: string[];
  checkoutSheet: { items: string[]; cents: number; kind?: 'tip' } | null;
  previewFelt: string | null;
  ageOk: boolean;
  stats: any | null;
  needSignup: boolean;
}

const ls = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
  del: (k: string) => {
    try {
      localStorage.removeItem(k);
    } catch {}
  },
};

let state: State = {
  conn: 'connecting',
  route: parseRoute(location.pathname),
  me: null,
  table: null,
  tableAt: 0,
  tableFresh: true,
  chat: [],
  blocks: [],
  muted: JSON.parse(ls.get(MUTE_KEY) ?? '[]'),
  pending: null,
  notice: null,
  error: null,
  review: null,
  history: null,
  emotes: [],
  emotesSeen: 0,
  lastEmote: null,
  quickChats: [],
  cart: [],
  checkoutSheet: null,
  previewFelt: null,
  ageOk: ls.get(AGE_KEY) === 'yes',
  stats: null,
  needSignup: !ls.get(TOKEN_KEY),
};
const subs = new Set<() => void>();
export function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
}
export const get = () => state;
export function useStore(): State {
  const [, force] = useState(0);
  const seen = state;
  useEffect(() => {
    const f = () => force((n) => n + 1);
    subs.add(f);
    if (state !== seen) f(); // a message arrived between render and subscribe
    return () => void subs.delete(f);
  }, []);
  return state;
}

export function confirmAge() {
  ls.set(AGE_KEY, 'yes');
  set({ ageOk: true });
}

let ws: WebSocket | null = null;
let retry = 0;
let retryTimer: number | undefined;
let lastSeedCommit = '';

// Outgoing messages are never dropped silently. While the socket is not open, or is open but not signed in yet (hello
// sent, `me` not back), they wait in `outbox` and are sent in order once the connection is signed in and, on a reconnect,
// the table has been re-opened. Before this, a click while the socket was reconnecting did nothing and nobody was told.
const outbox: string[] = [];
let signedIn = false; // this socket has a signed-in player and the rejoin openTable (if any) has been sent

export function send(msg: object) {
  const data = JSON.stringify(msg);
  const t = (msg as { t?: string }).t;
  if (ws && ws.readyState === WebSocket.OPEN) {
    // ping/hello/signup are connection-level: they never wait behind the sign-in of this socket.
    if (signedIn || t === 'ping' || t === 'hello' || t === 'signup') return void ws.send(data);
  } else if (t === 'ping') {
    return; // heartbeat only; the next ping goes out on the open socket
  }
  outbox.push(data);
  if (debugOn()) console.log('E2E-DEBUG send-queued ' + JSON.stringify({ at: new Date().toISOString(), readyState: ws ? ws.readyState : null, msg }));
}

function flushOutbox() {
  const sock = ws;
  if (!sock || sock.readyState !== WebSocket.OPEN || !signedIn) return;
  while (outbox.length && ws === sock && sock.readyState === WebSocket.OPEN) sock.send(outbox.shift()!);
}

function debugOn() {
  try {
    return ls.get('e2eDebug') === '1';
  } catch {
    return false;
  }
}

export function navigate(path: string, replace = false) {
  if (replace) history.replaceState(null, '', path);
  else history.pushState(null, '', path);
  onRoute();
}

/** Replaces /j/<token> in the address bar (no new history entry) and moves the app to the new route. */
function leaveInviteUrl(path: string) {
  history.replaceState(null, '', path);
  set({ route: parseRoute(path) });
}

function onRoute() {
  const route = parseRoute(location.pathname);
  const prev = state.route;
  set({ route });
  if (route.name === 'table' && state.me) send({ t: 'openTable', id: route.id });
  if (route.name === 'invite' && state.me) send({ t: 'useInvite', token: route.token });
  if (prev.name === 'table' && route.name !== 'table' && (route.name === 'home' || route.name === 'invite')) {
    send({ t: 'leaveTable' });
    set({ table: null, chat: [] });
  }
}
window.addEventListener('popstate', onRoute);

// Set when a socket reopens while we are already signed in. The server only puts a socket in a
// table's connections on openTable, so after a reconnect the first `me` reply to our hello must
// re-open the current table, or the player sits in a stale view and receives no updates.
let rejoinOnMe = false;

function afterSignedIn() {
  const r = state.route;
  if (r.name === 'table') send({ t: 'openTable', id: r.id });
  else if (r.name === 'invite') send({ t: 'useInvite', token: r.token });
}

function maybeSendSeed(t: any) {
  // Device randomness for the NEXT hand, sent only after the server posted its commit.
  if (!t || !t.me?.seated || !t.nextCommit || t.nextCommit === lastSeedCommit) return;
  lastSeedCommit = t.nextCommit;
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  send({ t: 'seed', commit: t.nextCommit, seed: toHex(b) });
}

function onMessage(m: any) {
  lastPong = Date.now();
  switch (m.t) {
    case 'session':
      ls.set(TOKEN_KEY, m.token);
      set({ needSignup: false, error: null }); // sign-up accepted: a sign-up error (e.g. reserved name) is done
      return;
    case 'me': {
      const first = !state.me;
      const rejoin = rejoinOnMe;
      rejoinOnMe = false;
      // a rename was accepted: its earlier error (e.g. reserved name) is done
      const renamed = !!state.me && state.me.name !== m.me.name;
      set(renamed ? { me: m.me, needSignup: false, error: null } : { me: m.me, needSignup: false });
      signedIn = true; // before the rejoin openTable, so it goes out before any queued action
      if (first || rejoin) afterSignedIn();
      flushOutbox();
      return;
    }
    case 'table': {
      const t = m.table;
      set({ table: t, tableAt: Date.now(), tableFresh: freshView, pending: null });
      freshView = false;
      if (state.route.name !== 'table' || state.route.id !== t.id) {
        if (state.route.name === 'home' || state.route.name === 'invite' || state.route.name === 'table') navigate('/t/' + t.id, state.route.name === 'invite');
      }
      maybeSendSeed(t);
      return;
    }
    case 'chatHistory':
      set({ chat: m.items });
      return;
    case 'chat':
      set({ chat: [...state.chat, m.item].slice(-80) });
      return;
    case 'chatRemoved':
      set({ chat: state.chat.filter((c) => c.id !== m.id) });
      return;
    case 'blocks':
      set({ blocks: m.ids });
      return;
    case 'pending':
      set({ pending: { id: m.table.id, name: m.table.name } });
      // The invite token is a credential for 24 h: once the request is accepted it must not stay in the address bar,
      // history or bookmarks. The "request sent" note is shown by the lobby.
      if (state.route.name === 'invite') leaveInviteUrl('/');
      return;
    case 'approved':
      set({ pending: null });
      if (state.route.name === 'invite') leaveInviteUrl('/t/' + m.table.id);
      send({ t: 'openTable', id: m.table.id });
      return;
    case 'kicked':
    case 'left':
      set({ table: null, chat: [] });
      if (m.t === 'kicked') set({ error: { code: 'kicked', at: Date.now() } });
      if (state.route.name === 'table') navigate('/', true);
      return;
    case 'notice':
      set({ notice: { code: m.code, amount: m.amount, at: Date.now() } });
      return;
    case 'error':
      if (m.code === 'badSession' || m.code === 'sessionExpired') {
        outbox.length = 0; // queued actions belong to the session that is gone; never replay them as someone else
        ls.del(TOKEN_KEY);
        set({ needSignup: true, me: null });
      }
      if (m.code === 'notMember' || m.code === 'banned' || m.code === 'noTable') {
        if (state.route.name === 'table') navigate('/', true);
      }
      set({ error: { code: m.code, at: Date.now() } });
      return;
    case 'review':
      set({ review: m });
      return;
    case 'historyText':
      set({ history: { name: m.name, text: m.text, count: m.count } });
      return;
    case 'emote': {
      if (state.muted.includes(m.playerId) || state.blocks.includes(m.playerId)) return; // mute/block apply to emotes
      const e = { id: m.id, seat: m.seat, item: m.item, at: Date.now() };
      set({ emotes: [...state.emotes.filter((x) => Date.now() - x.at < 2500), e], emotesSeen: state.emotesSeen + 1, lastEmote: m.item });
      return;
    }
    case 'quickChat': {
      // mute/block apply to quick-chat phrases exactly as to emotes; unknown phrase ids are dropped (fail closed)
      if (state.muted.includes(m.playerId) || state.blocks.includes(m.playerId)) return;
      if (!isQuickChatId(m.id) || typeof m.seat !== 'number' || m.seat < 0) return;
      const q = { uid: String(m.uid), seat: m.seat, id: m.id, at: Date.now(), playerId: String(m.playerId) };
      set({ quickChats: [...state.quickChats.filter((x) => x.seat !== q.seat && Date.now() - x.at < QUICK_CHAT_SHOW_MS), q] });
      return;
    }
    case 'stats':
      set({ stats: m.stats });
      return;
    case 'checkoutClosed':
      set({ checkoutSheet: { items: m.items, cents: m.cents, kind: m.kind === 'tip' ? 'tip' : undefined } });
      return;
  }
}

// Reconnect without console errors (gate 50263277503, invite-restart): while the server is down, every refused WebSocket
// attempt is logged by the browser as a console error. After a drop, the client asks the probe service worker
// (client/public/reconnect-probe-sw.js) whether /healthz answers, and opens the socket only when it does. The same back-off
// as before (600, 1200, 2400 ms ... capped at 300 * 2^6) spaces the probes. If service workers are unavailable, or the worker
// does not answer, it falls back to connecting directly, as before.
let dropped = false;
let probeRun = 0;
const PROBE_TIMEOUT_MS = 2500;
const PROBE_SW_WAIT_MS = 3000;

let probeWorker: Promise<ServiceWorker | null> | null = null;
function probeController(): Promise<ServiceWorker | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !window.isSecureContext) return Promise.resolve(null);
  probeWorker ??= navigator.serviceWorker
    .register('/reconnect-probe-sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then((reg) => reg.active)
    .catch(() => null);
  return probeWorker;
}

/** true = server answered, false = server down, null = no probe available (connect directly). */
async function serverUp(): Promise<boolean | null> {
  const sw = await Promise.race([probeController(), new Promise<null>((r) => setTimeout(() => r(null), PROBE_SW_WAIT_MS))]);
  if (!sw) return null;
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    const timer = window.setTimeout(() => resolve(null), PROBE_TIMEOUT_MS);
    ch.port1.onmessage = (e) => {
      clearTimeout(timer);
      resolve(!!(e.data && e.data.ok));
    };
    sw.postMessage({ t: 'probe' }, [ch.port2]);
  });
}

function scheduleReconnect() {
  dropped = true;
  retry = Math.min(retry + 1, 6);
  clearTimeout(retryTimer);
  retryTimer = window.setTimeout(() => void reconnectWhenUp(), 300 * 2 ** retry);
}

async function reconnectWhenUp() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  const run = ++probeRun;
  const up = await serverUp();
  if (run !== probeRun) return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  if (up === false) {
    retry = Math.min(retry + 1, 6);
    clearTimeout(retryTimer);
    retryTimer = window.setTimeout(() => void reconnectWhenUp(), 300 * 2 ** retry);
    return;
  }
  connect();
}

let freshView = true; // the next table view is the first one on this connection
export function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  clearTimeout(retryTimer);
  probeRun++; // a direct connect cancels a waiting probe loop
  set({ conn: 'connecting' });
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const sock = new WebSocket(`${proto}//${location.host}/ws`);
  ws = sock;
  sock.onopen = () => {
    retry = 0;
    dropped = false;
    startHeartbeat(sock);
    lastSeedCommit = '';
    freshView = true;
    signedIn = false;
    set({ conn: 'open' });
    const token = ls.get(TOKEN_KEY);
    rejoinOnMe = !!(token && state.me);
    if (token) send({ t: 'hello', token });
    else {
      set({ needSignup: true });
      // no session yet: a signup clicked while the socket was still connecting goes out now (its `me` then flushes the rest)
      for (let i = 0; i < outbox.length; ) {
        if ((JSON.parse(outbox[i]) as { t?: string }).t === 'signup') sock.send(outbox.splice(i, 1)[0]);
        else i++;
      }
    }
  };
  sock.onmessage = (ev) => {
    try {
      onMessage(JSON.parse(String(ev.data)));
    } catch {}
  };
  sock.onclose = () => {
    if (ws !== sock) return;
    ws = null;
    signedIn = false;
    set({ conn: 'closed', me: state.me });
    scheduleReconnect();
  };
  sock.onerror = () => {};
}

// iOS Safari can leave a socket silently dead after backgrounding: ping, and if no pong
// arrives in time, drop it and reconnect (which pulls a fresh full table snapshot).
let hb: number | undefined;
let lastPong = 0;
function startHeartbeat(sock: WebSocket) {
  clearInterval(hb);
  lastPong = Date.now();
  hb = window.setInterval(() => {
    if (ws !== sock) return clearInterval(hb);
    if (Date.now() - lastPong > 25000) {
      try {
        sock.close();
      } catch {}
      return;
    }
    send({ t: 'ping' });
  }, 10000);
}

const wake = () => {
  if (document.visibilityState === 'visible' && (!ws || ws.readyState === WebSocket.CLOSED)) {
    retry = 0;
    // after a dropped connection, check the server is back before opening a socket (no console error while it is down)
    if (dropped) void reconnectWhenUp();
    else connect();
  }
};
void probeController();
document.addEventListener('visibilitychange', wake);
window.addEventListener('pageshow', wake);
window.addEventListener('online', wake);

export function toggleMute(playerId: string) {
  const muted = state.muted.includes(playerId) ? state.muted.filter((x) => x !== playerId) : [...state.muted, playerId];
  ls.set(MUTE_KEY, JSON.stringify(muted));
  set({ muted });
}

export function signOutLocal() {
  ls.del(TOKEN_KEY);
}
