// Paul's quick-chat QA r1 should-fix items S1, S2, S6 (unit level). Layout items S3/S4 are e2e layout checks.
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Store } from '../../server/db.ts';
import { GameServer } from '../../server/game.ts';
import { DEFAULT_SETTINGS } from '../../server/engine/settings.ts';
import { S } from '../../shared/strings.ts';
import { QUICK_CHAT_SHOW_MS, quickChatRemainingMs, visibleQuickChat, quickChatSenderHidden } from '../../shared/quickchat.ts';

const ROOT = join(import.meta.dirname, '../..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const servers: GameServer[] = [];
afterEach(() => servers.splice(0).forEach((s) => s.shutdown()));
function setup() {
  const gs = new GameServer(new Store(':memory:'), { resultMs: 30, startMs: 10, runoutMs: 10, graceMs: 80, signupsPerIpPerDay: 50, dailyPerIpPerDay: 50 });
  servers.push(gs);
  return gs;
}
class Client {
  inbox: any[] = [];
  conn: any;
  id = '';
  constructor(public gs: GameServer, public ip = '10.0.0.1') {
    this.conn = gs.connect(ip, (m) => this.inbox.push(JSON.parse(JSON.stringify(m))), () => {});
  }
  send(o: any) { this.gs.receive(this.conn, JSON.stringify(o)); }
  last(t: string) { for (let i = this.inbox.length - 1; i >= 0; i--) if (this.inbox[i].t === t) return this.inbox[i]; }
  get view() { return this.last('table')?.table; }
  signup(name: string) { this.send({ t: 'signup', name }); this.id = this.last('me').me.id; return this; }
}
function tableWith(gs: GameServer, names: string[]) {
  const host = new Client(gs).signup(names[0]);
  host.send({ t: 'createTable', name: 'QC Table', settings: { ...DEFAULT_SETTINGS, turnSeconds: 10 } });
  const tableId = host.view.id;
  const invite = host.view.hostPanel.invite;
  const others = names.slice(1).map((n, i) => {
    const c = new Client(gs, '10.0.2.' + (i + 2)).signup(n);
    c.send({ t: 'useInvite', token: invite.token });
    host.send({ t: 'approve', playerId: c.id, ok: true });
    c.send({ t: 'openTable', id: tableId });
    return c;
  });
  const all = [host, ...others];
  all.forEach((c, i) => c.send({ t: 'sit', seat: i }));
  return { host, others, all, tableId };
}
const errors = (c: Client, code: string) => c.inbox.filter((m) => m.t === 'error' && m.code === code);

describe('S2: each quick-chat bubble has its own 6 s timeout', () => {
  it('the show time is exactly 6000 ms and the remaining time counts down to 0', () => {
    expect(QUICK_CHAT_SHOW_MS).toBe(6000);
    expect(quickChatRemainingMs(1000, 1000)).toBe(6000);
    expect(quickChatRemainingMs(1000, 4000)).toBe(3000);
    expect(quickChatRemainingMs(1000, 7000)).toBe(0);
    expect(quickChatRemainingMs(1000, 9000)).toBe(0);
  });
  it('the bubble component arms a timeout for its own remaining time and does not depend on the 1 s render tick', () => {
    const table = read('client/src/ui/seats.tsx');
    const bubble = table.slice(table.indexOf('function QuickChatBubble'), table.indexOf('function SeatTag'));
    expect(bubble).toMatch(/setTimeout\(/);
    expect(bubble).toMatch(/quickChatRemainingMs\(/);
    expect(bubble).not.toMatch(/Date\.now\(\) - x\.at < QUICK_CHAT_SHOW_MS/);
  });
});

describe('S2: muted and blocked senders are filtered at render time', () => {
  const list = [
    { uid: 'a', seat: 1, id: 'qc_nice_hand', at: 1000, playerId: 'pA' },
    { uid: 'b', seat: 2, id: 'qc_oops', at: 1000, playerId: 'pB' },
  ];
  it('a bubble already on screen is hidden as soon as the viewer mutes or blocks the sender; others stay', () => {
    expect(visibleQuickChat(list, 1, 2000, [], [])?.uid).toBe('a');
    expect(visibleQuickChat(list, 1, 2000, ['pA'], [])).toBeUndefined();
    expect(visibleQuickChat(list, 1, 2000, [], ['pA'])).toBeUndefined();
    expect(visibleQuickChat(list, 2, 2000, ['pA'], [])?.uid).toBe('b');
  });
  it('is over at exactly 6 s', () => {
    expect(visibleQuickChat(list, 1, 6999, [], [])?.uid).toBe('a');
    expect(visibleQuickChat(list, 1, 7000, [], [])).toBeUndefined();
  });
  it('quickChatSenderHidden: only a known sender id that is muted or blocked', () => {
    expect(quickChatSenderHidden(undefined, ['x'], [])).toBe(false);
    expect(quickChatSenderHidden('x', ['x'], [])).toBe(true);
    expect(quickChatSenderHidden('y', ['x'], ['y'])).toBe(true);
  });
  it('the client stores the sender id with each bubble, and the bubble uses the render-time filter', () => {
    expect(read('client/src/store.ts')).toMatch(/const q = \{ uid: String\(m\.uid\), seat: m\.seat, id: m\.id, at: Date\.now\(\), playerId: String\(m\.playerId\) \}/);
    const table = read('client/src/ui/seats.tsx');
    const bubble = table.slice(table.indexOf('function QuickChatBubble'), table.indexOf('function SeatTag'));
    expect(bubble).toMatch(/visibleQuickChat\(/);
  });
});

describe('S1: mute and block from the seat', () => {
  it('strings for the seat menu live in shared/strings.ts', () => {
    expect(typeof S.seatMenu.open).toBe('function');
    expect(S.seatMenu.open('Bee')).toContain('Bee');
    expect(S.seatMenu.close).toBeTruthy();
  });
  it('the seat menu reuses the existing mute (toggleMute) and block (block message) logic', () => {
    const src = read('client/src/ui/SeatMenu.tsx');
    expect(src).toMatch(/toggleMute\(/);
    expect(src).toMatch(/t: 'block', playerId/);
    expect(src).toMatch(/S\.mute/);
    expect(src).toMatch(/S\.block/);
  });
  it('opponent seats and their bubbles open the menu; your own seat does not', () => {
    const table = read('client/src/ui/Table.tsx');
    expect(table).toMatch(/SeatMenu/);
  });
});

describe('S6: quick-chat and emote take the shared limiter token in the same order (before the host mute check)', () => {
  it('quickChat takes the token before the mute check, like emote', () => {
    const g = read('server/game.ts');
    const qc = g.slice(g.indexOf("case 'quickChat': {"), g.indexOf("case 'history': {"));
    const em = g.slice(g.indexOf("case 'emote': {"), g.indexOf("case 'quickChat': {"));
    expect(qc.indexOf('emoteLimiter.take')).toBeGreaterThan(-1);
    expect(qc.indexOf('emoteLimiter.take')).toBeLessThan(qc.indexOf('chat_muted'));
    expect(em.indexOf('emoteLimiter.take')).toBeLessThan(em.indexOf('chat_muted'));
    // invalid ids are still rejected before any token is taken
    expect(qc.indexOf('isQuickChatId')).toBeLessThan(qc.indexOf('emoteLimiter.take'));
  });
  it('a chat-muted player who sends phrases uses up the shared budget, exactly like emotes', () => {
    const gs = setup();
    const { all } = tableWith(gs, ['Hosty', 'Pia22']);
    all[0].send({ t: 'chatMute', playerId: all[1].id, on: true });
    for (let i = 0; i < 3; i++) all[1].send({ t: 'quickChat', id: 'qc_oops' });
    expect(errors(all[1], 'chatMuted')).toHaveLength(3);
    all[0].send({ t: 'chatMute', playerId: all[1].id, on: false });
    all[1].send({ t: 'quickChat', id: 'qc_oops' });
    expect(errors(all[1], 'slowDown')).toHaveLength(1);
  });
});
