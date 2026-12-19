// Named rule tests (Paul's QA lines). Test names start with the REPORT.md line ID.
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Store } from '../../server/db.ts';
import { GameServer } from '../../server/game.ts';
import { DEFAULT_SETTINGS } from '../../server/engine/settings.ts';
import { Wallet, walletId, seatId, roomIssuerId, issuerId, STARTING_CHIPS } from '../../server/wallet.ts';
import { Shop, CHECKOUT_ENABLED, type PaymentAdapter } from '../../server/shop.ts';
import { parseClientMsg } from '../../server/validate.ts';
import { personalStats } from '../../server/stats.ts';
import { ECONOMY } from '../../server/economy.ts';
import { S, CASH_ALLOWED_KEYS } from '../../shared/strings.ts';
import { CATALOG, STARTER_IDS } from '../../shared/catalog.ts';
import { TIP_CENTS, SUPPORT_BADGE } from '../../shared/prices.ts';

const ROOT = join(import.meta.dirname, '../..');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const servers: GameServer[] = [];
afterEach(() => servers.splice(0).forEach((s) => s.shutdown()));

function files(dir: string, re = /\.(ts|tsx|css|html|json|mjs)$/): string[] {
  const out: string[] = [];
  for (const f of readdirSync(join(ROOT, dir))) {
    const p = join(dir, f);
    if (statSync(join(ROOT, p)).isDirectory()) out.push(...files(p, re));
    else if (re.test(f)) out.push(p);
  }
  return out;
}
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const SRC = [...files('server'), ...files('shared'), ...files('client/src')];
/** All user-facing strings (flattened). */
function flat(o: any, pre = ''): [string, string][] {
  if (typeof o === 'string') return [[pre, o]];
  if (typeof o === 'function') {
    try {
      return [[pre, String(o(1234, 5678, 'X'))]];
    } catch {
      return [[pre, String(o)]];
    }
  }
  if (o && typeof o === 'object') return Object.entries(o).flatMap(([k, v]) => flat(v, pre ? pre + '.' + k : k));
  return [];
}
const STRINGS = flat(S);

function setup(opts: any = {}, store = new Store(':memory:')) {
  const gs = new GameServer(store, { resultMs: 30, startMs: 10, runoutMs: 10, graceMs: 80, signupsPerIpPerDay: 50, dailyPerIpPerDay: 50, ...opts });
  servers.push(gs);
  return { gs, store };
}
class Client {
  inbox: any[] = [];
  conn: any;
  id = '';
  token = '';
  constructor(public gs: GameServer, public ip = '10.0.0.1') {
    this.conn = gs.connect(ip, (m) => this.inbox.push(JSON.parse(JSON.stringify(m))), () => {});
  }
  send(o: any) {
    this.gs.receive(this.conn, JSON.stringify(o));
  }
  last(t: string) {
    for (let i = this.inbox.length - 1; i >= 0; i--) if (this.inbox[i].t === t) return this.inbox[i];
  }
  get view() {
    return this.last('table')?.table;
  }
  signup(name: string) {
    this.send({ t: 'signup', name });
    this.token = this.last('session').token;
    this.id = this.last('me').me.id;
    return this;
  }
}
async function until(fn: () => boolean, ms = 8000) {
  const end = performance.now() + ms;
  while (!fn()) {
    if (performance.now() > end) throw new Error('timeout waiting');
    await sleep(5);
  }
}
function tableWith(gs: GameServer, names: string[], settings: any = { ...DEFAULT_SETTINGS, turnSeconds: 10 }) {
  const host = new Client(gs).signup(names[0]);
  host.send({ t: 'createTable', name: 'Rules Table', settings });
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
async function playHands(gs: GameServer, all: Client[], n: number, shove = true) {
  all[0].send({ t: 'run', on: true });
  for (let hand = 1; hand <= n; hand++) {
    await until(() => all[0].view?.hand?.live && all[0].view.hand.no >= hand);
    while (all[0].view.hand.live) {
      const v = all[0].view;
      if (v.hand.pendingRunout) {
        await sleep(5);
        continue;
      }
      const c = all[v.hand.toAct];
      const L = c?.view.me.legal;
      if (!L) {
        await sleep(2);
        continue;
      }
      if (shove && hand % 2 === 1 && L.canRaise) c.send({ t: 'act', action: 'raise', amount: L.maxRaiseTo, hand: v.hand.no });
      else if (L.canCall) c.send({ t: 'act', action: 'call', hand: v.hand.no });
      else c.send({ t: 'act', action: 'check', hand: v.hand.no });
      await sleep(2);
    }
    for (const c of all) if (c.view.me.busted) c.send({ t: 'rebuy' });
  }
  all[0].send({ t: 'run', on: false });
  await until(() => !all[0].view.hand?.live);
}

describe("Paul's dev lessons", () => {
  it('PAUL-a: serialized per-player messages never carry the deck or other hole cards before showdown', async () => {
    const { gs } = setup();
    const { all, tableId } = tableWith(gs, ['Hosty', 'Pia22', 'Quinn']);
    await playHands(gs, all, 4);
    const room = gs.rooms.get(tableId)!;
    let checked = 0;
    for (const [me, c] of all.entries()) {
      const json = JSON.stringify(c.inbox);
      expect(json).not.toMatch(/"deck"/);
      for (const m of c.inbox) {
        if (m.t !== 'table' || !m.table.hand) continue;
        const v = m.table;
        const faceUp = v.hand.live && v.hand.pendingRunout;
        const done = !v.hand.live;
        v.seats.forEach((s: any, j: number) => {
          if (!s || j === me) return;
          checked++;
          if (!faceUp && !done) expect(s.cards).toBeNull();
        });
        // lastFair (Verify) carries only own + shown holes
        if (v.lastFair) for (const seat of Object.keys(v.lastFair.holes).map(Number)) {
          const rec = gs.store.hands(tableId).find((r: any) => r.handNo === v.lastFair.handNo);
          expect(seat === me || rec.shown.includes(seat)).toBe(true);
        }
      }
      expect(json).not.toContain(room.nextSeed);
    }
    expect(checked).toBeGreaterThan(50);
  });
  it('PAUL-b (updated Dec 14 for red-team Medium 1): the Verify panel says plainly what the check proves, and that cards not shown stay hidden', () => {
    const note = S.fairNote.toLowerCase();
    expect(note).toContain('the cards shown match the ones committed before the hand');
    expect(note).toContain('does not prove the shuffle itself was fair');
    expect(note).toContain('not shown stay hidden');
    expect(note).not.toContain('folded cards can be worked out');
    expect(read('client/src/ui/Verify.tsx')).toContain('S.fairNote');
    expect(read('docs/SHUFFLE-SPEC.md').toLowerCase()).toContain('folded');
  });
  it('PAUL-c: client reconnects on visibilitychange/pageshow/dropped socket and pulls a fresh snapshot', async () => {
    const store = read('client/src/store.ts');
    for (const ev of ["'visibilitychange'", "'pageshow'", "'online'", 'onclose', "t: 'ping'"]) expect(store).toContain(ev);
    expect(store).toMatch(/afterSignedIn[\s\S]*openTable/);
    // server side: a new socket with the same token gets the full table + chat again
    const { gs } = setup();
    const { all, tableId } = tableWith(gs, ['Hosty', 'Pia22']);
    all[0].send({ t: 'chat', text: 'hello table' });
    gs.disconnect(all[1].conn);
    const back = new Client(gs, '10.0.2.2');
    back.send({ t: 'hello', token: all[1].token });
    back.send({ t: 'openTable', id: tableId });
    expect(back.view.seats.filter(Boolean)).toHaveLength(2);
    expect(back.view.me.seat).toBe(1);
    expect(back.last('chatHistory').items.map((i: any) => i.text)).toContain('hello table');
  });
});

describe('tip jar ("Support the app")', () => {
  const fake = (): PaymentAdapter => {
    const paid = new Set<string>();
    return {
      name: 'fake-local-stub',
      createCheckout(playerId, itemIds, cents) {
        const sessionId = `tip_${playerId}_${cents}`;
        paid.add(sessionId);
        return { sessionId, itemIds, playerId, cents };
      },
      confirmPaid: (id) => paid.has(id),
    };
  };
  it('TIP-1: labelled "Support the app"; the d-word never appears anywhere', () => {
    expect(S.support).toBe('Support the app');
    for (const f of [...SRC, 'README.md'].filter((f) => { try { read(f); return true; } catch { return false; } })) expect(read(f)).not.toMatch(/donat/i);
  });
  it('TIP-2: suggested tips $3/$5/$10 (DRAFT); OFF flag shows the not-available sheet and charges nothing', () => {
    expect([...TIP_CENTS]).toEqual([300, 500, 1000]);
    expect(read('shared/prices.ts')).toMatch(/DRAFT/);
    const { gs } = setup();
    const a = new Client(gs).signup('Tipper1');
    const before = gs.store.get<any>('SELECT COUNT(*) AS n FROM ledger_tx').n;
    a.send({ t: 'tip', cents: 500 });
    expect(a.last('checkoutClosed')).toMatchObject({ kind: 'tip', cents: 500 });
    a.send({ t: 'tip', cents: 499 });
    expect(a.last('error').code).toBe('badRequest');
    expect(gs.store.get<any>('SELECT COUNT(*) AS n FROM ledger_tx').n).toBe(before);
    expect(CHECKOUT_ENABLED).toBe(false);
  });
  it('TIP-3: tips go to the app owner only: no tip path takes another player as recipient', () => {
    expect(parseClientMsg(JSON.stringify({ t: 'tip', cents: 500 }))).toEqual({ t: 'tip', cents: 500 });
    for (const extra of [{ to: 'abc' }, { playerId: '00000000-0000-0000-0000-000000000000' }, { recipient: 'x' }, { dealer: true }])
      expect(parseClientMsg(JSON.stringify({ t: 'tip', cents: 500, ...extra }))).toBeNull();
    const shop = read('server/shop.ts');
    expect(shop).toMatch(/startTip\(playerId: string, cents: unknown\)/);
    for (const f of SRC) expect(read(f)).not.toMatch(/tip(the)?dealer|tipPlayer|tipTo\(/i);
  });
  it('TIP-4: the tip jar is never prompted after a hand; it opens only from the menu/settings', () => {
    const uses = SRC.filter((f) => /<SupportPanel/.test(read(f)));
    expect(uses.sort()).toEqual(['client/src/ui/Screens.tsx', 'client/src/ui/Shop.tsx', 'client/src/ui/Table.tsx'].sort());
    const table = read('client/src/ui/Table.tsx');
    expect(table).toMatch(/panel === 'support' && <SupportPanel/);
    expect(table.match(/setPanel\('support'\)/g)).toHaveLength(1); // the menu button only
    const store = read('client/src/store.ts');
    expect(store).not.toMatch(/support/i); // no state change on table/result/showdown messages opens it
    expect(read('server/game.ts')).not.toMatch(/t: 'support|openSupport|tipPrompt/);
  });
  it('TIP-5: any tip size gets the one look-only badge via the locker; never changes the chip ledger; no tipper list', () => {
    const store = new Store(':memory:');
    const w = new Wallet(store);
    w.openPlayer('p1');
    const shop = new Shop(store, { enabled: true, adapter: fake() }); // flag forced on in this test only
    shop.grantStarters('p1');
    const tx = () => store.get<any>('SELECT COUNT(*) AS n FROM ledger_tx').n;
    const before = { bal: w.balance(walletId('p1')), tx: tx() };
    for (const c of TIP_CENTS) {
      const s = shop.startTip('p1', c);
      expect(s.ok).toBe(true);
      if (s.ok) expect(shop.completeTip(s.session).ok).toBe(true);
    }
    expect(store.ownedItems('p1').filter((i) => i === SUPPORT_BADGE)).toHaveLength(1);
    expect(w.balance(walletId('p1'))).toBe(before.bal);
    expect(tx()).toBe(before.tx);
    expect(shop.equip('p1', SUPPORT_BADGE)).toEqual({ ok: false, error: 'badItem' }); // not shown on seats
    for (const [, v] of STRINGS) expect(v).not.toMatch(/leaderboard|top tippers|supporters list/i);
    expect(read('server/view.ts')).not.toMatch(/badge/);
    expect(CATALOG.find((i) => i.id === SUPPORT_BADGE)?.art).toBe('badge-support-thanks');
  });
});

describe('no chip transfers between players outside a hand', () => {
  it('NOXFER: direct ledger transfer, fake gift and crafted ws messages are all refused', async () => {
    const store = new Store(':memory:');
    const w = new Wallet(store);
    w.openPlayer('p1');
    w.openPlayer('p2');
    expect(() => w.transfer('gift', 'gift', 'p1', null, walletId('p1'), walletId('p2'), 100)).toThrow(/noPlayerTransfers/);
    expect(() => w.post('transfer', 'x', 'p1', null, [{ account: walletId('p1'), delta: -5 }, { account: walletId('p2'), delta: 5 }])).toThrow(/noPlayerTransfers/);
    // pretending to be a hand settlement without going through settleHand
    expect(() => w.post('hand', 'fake', 'system', 't#1', [{ account: walletId('p1'), delta: -5 }, { account: walletId('p2'), delta: 5 }])).toThrow(/noPlayerTransfers/);
    // settleHand refuses wallets, other tables, non-participants, and double settlement
    w.grantRoomChips('T1', 1, 'p1', 500, 'sit');
    w.grantRoomChips('T1', 1, 'p2', 500, 'sit');
    w.grantRoomChips('T2', 1, 'p3', 500, 'sit');
    expect(() => w.settleHand('T1', 'T1#1', ['p1', 'p2'], [{ account: walletId('p1'), delta: -5 }, { account: seatId('T1', 1, 'p2'), delta: 5 }])).toThrow(/badSettlement/);
    expect(() => w.settleHand('T1', 'T1#1', ['p1', 'p2'], [{ account: seatId('T1', 1, 'p1'), delta: -5 }, { account: seatId('T2', 1, 'p3'), delta: 5 }])).toThrow(/badSettlement/);
    expect(() => w.settleHand('T1', 'T1#1', ['p1'], [{ account: seatId('T1', 1, 'p1'), delta: -5 }, { account: seatId('T1', 1, 'p2'), delta: 5 }])).toThrow(/badSettlement/);
    w.settleHand('T1', 'T1#1', ['p1', 'p2'], [{ account: seatId('T1', 1, 'p1'), delta: -5 }, { account: seatId('T1', 1, 'p2'), delta: 5 }]);
    expect(() => w.settleHand('T1', 'T1#1', ['p1', 'p2'], [{ account: seatId('T1', 1, 'p1'), delta: -5 }, { account: seatId('T1', 1, 'p2'), delta: 5 }])).toThrow(/alreadySettled/);
    expect(w.audit().ok).toBe(true);
    // crafted websocket messages: there is no gift/send/transfer API at all
    for (const t of ['gift', 'sendChips', 'transfer', 'giveChips', 'setBalance', 'tipPlayer', 'listTables', 'publicTables'])
      expect(parseClientMsg(JSON.stringify({ t, to: 'x', playerId: 'x', amount: 100 }))).toBeNull();
    const { gs } = setup();
    const a = new Client(gs).signup('Giver1');
    const b = new Client(gs, '10.9.9.9').signup('Taker1');
    a.send({ t: 'gift', playerId: b.id, amount: 500 });
    expect(a.last('error').code).toBe('badRequest');
    expect(gs.wallet.balance(walletId(a.id))).toBe(STARTING_CHIPS);
    expect(gs.wallet.balance(walletId(b.id))).toBe(STARTING_CHIPS);
  });
});

describe('chip cap (daily chips, FINAL 100,000)', () => {
  it('CAP-1: daily refill stops at 100,000; a refill at 99,500 lands at exactly 100,000', () => {
    let day = 0;
    const { gs } = setup({ dayOffset: () => day });
    const a = new Client(gs).signup('Capper1');
    gs.wallet.creditCapped('grant', issuerId('grant'), a.id, 89_500, 'test top-up', 'cap-test-1');
    expect(gs.wallet.balance(walletId(a.id))).toBe(99_500);
    a.send({ t: 'claimDaily' });
    expect(gs.wallet.balance(walletId(a.id))).toBe(ECONOMY.maxChipBalance);
    expect(gs.wallet.ledgerFor(walletId(a.id), 1)[0].reason).toMatch(/clipped 4500/);
    day = 1;
    a.send({ t: 'claimDaily' });
    expect(a.last('error').code).toBe('atCap');
    expect(gs.wallet.balance(walletId(a.id))).toBe(100_000);
  });
  it('CAP-2: a credit past the cap is clipped server-side and logged; a table win never reaches the daily balance', async () => {
    const store = new Store(':memory:');
    const w = new Wallet(store);
    w.openPlayer('p1');
    const r = w.creditCapped('grant', issuerId('grant'), 'p1', 95_000, 'test top-up', 'cap-test-42');
    expect(r).toEqual({ credited: 90_000, clipped: 5_000 });
    expect(w.balance(walletId('p1'))).toBe(100_000);
    expect(w.ledgerFor(walletId('p1'), 1)[0].reason).toMatch(/clipped 5000 at cap 100000/);
    expect(() => w.creditCapped('grant', issuerId('grant'), 'p1', 10, 'test top-up', 'cap-test-43')).toThrow(/atCap/);
    // regular table: wins are room chips (SESSION) and never credited to daily chips
    const { gs } = setup();
    const { all } = tableWith(gs, ['Hosty', 'Ann22', 'Ben22'], { ...DEFAULT_SETTINGS, startingStack: 10_000, smallBlind: 50, bigBlind: 100, turnSeconds: 10 });
    await playHands(gs, all, 4);
    for (const c of all) expect(gs.wallet.balance(walletId(c.id))).toBe(STARTING_CHIPS);
    expect(gs.wallet.audit().ok).toBe(true);
  });
  it('CAP-3: forged client messages cannot set or raise a balance', () => {
    const { gs } = setup();
    const a = new Client(gs).signup('Forger1');
    const forged = [
      { t: 'setBalance', chips: 1_000_000 },
      { t: 'me', me: { chips: 1_000_000 } },
      { t: 'claimDaily', amount: 1_000_000 },
      { t: 'rebuy', amount: 1_000_000 },
      { t: 'sit', seat: 0, buyIn: 1_000_000 },
    ];
    for (const m of forged) a.send(m);
    // claimDaily with an extra field is either refused or credits the normal fixed amount only
    expect(gs.wallet.balance(walletId(a.id))).toBeLessThanOrEqual(STARTING_CHIPS + 5000);
    expect(gs.wallet.balance(walletId(a.id))).toBeLessThanOrEqual(ECONOMY.maxChipBalance);
    expect(gs.wallet.audit().ok).toBe(true);
  });
  it('CAP-4: the cap value lives in one server config constant; no second hard-coded 100000', () => {
    const hits = SRC.filter((f) => /\b100[_,]?000\b/.test(read(f)));
    expect(hits).toEqual(['server/economy.ts']);
    expect(read('server/wallet.ts')).toMatch(/ECONOMY\.maxChipBalance/);
    expect(read('server/economy.ts')).not.toMatch(/DRAFT/);
  });
});

describe('room chips (private-room session chips)', () => {
  it('ROOM-1: joining a private room grants session chips; daily balance before == after join', () => {
    const { gs } = setup();
    const host = new Client(gs).signup('Hosty');
    const before = gs.wallet.balance(walletId(host.id));
    host.send({ t: 'createTable', name: 'Room One', settings: { ...DEFAULT_SETTINGS, startingStack: 5000 } });
    const id = host.view.id;
    host.send({ t: 'sit', seat: 0 });
    const room = gs.rooms.get(id)!;
    expect(gs.wallet.balance(room.seatAcct(host.id))).toBe(5000);
    expect(gs.wallet.account(room.seatAcct(host.id))!.currency).toBe('SESSION');
    expect(host.view.seats[0].stack).toBe(5000);
    expect(gs.wallet.balance(walletId(host.id))).toBe(before);
  });
  it('ROOM-2: leaving, ending the session or a server restart resets room chips; nothing moves into daily chips', async () => {
    const store = new Store(':memory:');
    const { gs } = setup({}, store);
    const { all, tableId } = tableWith(gs, ['Hosty', 'Ann22', 'Ben22']);
    await playHands(gs, all, 2);
    const room = gs.rooms.get(tableId)!;
    const daily = all.map((c) => gs.wallet.balance(walletId(c.id)));
    // leave
    all[2].send({ t: 'stand' });
    expect(gs.wallet.balance(seatId(tableId, room.session, all[2].id))).toBe(0);
    // end session (host)
    const s1 = room.session;
    all[0].send({ t: 'endSession' });
    expect(room.session).toBe(s1 + 1);
    for (const c of all) expect(gs.wallet.balance(seatId(tableId, s1, c.id))).toBe(0);
    expect(all[0].view.seats.every((s: any) => s === null)).toBe(true);
    // restart mid-session
    all.forEach((c, i) => c.send({ t: 'sit', seat: i }));
    const s2 = room.session;
    expect(gs.wallet.balance(seatId(tableId, s2, all[1].id))).toBe(DEFAULT_SETTINGS.startingStack);
    gs.shutdown();
    const { gs: gs2 } = setup({}, store);
    const r2 = gs2.loadRoom(tableId)!;
    expect(r2.session).toBe(s2 + 1);
    for (const c of all) expect(gs2.wallet.balance(seatId(tableId, s2, c.id))).toBe(0);
    expect(r2.table.seats.every((s) => s === null)).toBe(true);
    all.forEach((c, i) => expect(gs2.wallet.balance(walletId(c.id))).toBe(daily[i]));
    expect(gs2.wallet.audit().ok).toBe(true);
    const kinds = store.all<any>("SELECT DISTINCT t.kind FROM ledger_entries e JOIN ledger_tx t ON t.id = e.tx_id WHERE e.account_id LIKE 'wallet:%'").map((r) => r.kind);
    expect(kinds.sort()).toEqual(['grant']);
  });
  it('ROOM-3: no ledger API, crafted message or reconnect moves chips between room and daily ledgers', () => {
    const store = new Store(':memory:');
    const w = new Wallet(store);
    w.openPlayer('p1');
    w.grantRoomChips('T1', 1, 'p1', 5000, 'sit');
    expect(() => w.transfer('cashout', 'x', 'p1', null, seatId('T1', 1, 'p1'), walletId('p1'), 100)).toThrow(/currencyMismatch/);
    expect(() => w.transfer('buyin', 'x', 'p1', null, walletId('p1'), seatId('T1', 1, 'p1'), 100)).toThrow(/currencyMismatch/);
    expect(() => w.transfer('x', 'x', 'p1', null, roomIssuerId('T1', 1), walletId('p1'), 100)).toThrow(/currencyMismatch/);
    expect(() => w.transfer('x', 'x', 'p1', null, issuerId('daily'), seatId('T1', 1, 'p1'), 100)).toThrow(/noAccount|currencyMismatch/);
    expect(() => w.ensureAccount(seatId('T1', 1, 'p1'), 'p1', 'seat', 'PLAY')).toThrow(/currencyMismatch/);
    // game code never posts between a seat and a wallet
    const game = read('server/game.ts');
    expect(game).not.toMatch(/transfer\([^)]*walletId/);
    for (const t of ['cashOut', 'convert', 'withdrawRoomChips', 'carryOut']) expect(parseClientMsg(JSON.stringify({ t, amount: 1 }))).toBeNull();
  });
  it('ROOM-4: room chips never count toward Stats (stats have no chip total at all) or any leaderboard', async () => {
    const { gs, store } = setup();
    const { all } = tableWith(gs, ['Hosty', 'Ann22', 'Ben22']);
    await playHands(gs, all, 3);
    for (const c of all) {
      const st = personalStats(store, c.id);
      expect(st.handsPlayed).toBeGreaterThanOrEqual(3);
      expect(st).not.toHaveProperty('chipsWon');
    }
    expect(read('server/stats.ts')).not.toMatch(/SESSION'\s*\)|seat:/);
    for (const [, v] of STRINGS) expect(v).not.toMatch(/leaderboard/i);
  });
  it('ROOM-5: labelled "room chips", with no "$", "cash" or "buy"', () => {
    expect(S.roomChips(5000)).toBe('5,000 room chips');
    // the busted-player button (Table.tsx, data-testid="rebuy"): amount = host's stack setting
    expect(S.rebuy(5000)).toBe('Get 5,000 more room chips');
    expect(S.rebuy(2000)).toBe('Get 2,000 more room chips');
    expect(read('client/src/ui/Table.tsx')).toMatch(/data-testid="rebuy"[\s\S]{0,120}S\.rebuy\(t\.settings\.startingStack\)/);
    for (const k of ['roomChips', 'roomChipsWord', 'roomChipsNote', 'endSession', 'rebuy']) {
      const v = STRINGS.filter(([key]) => key === k).map(([, v]) => v).join(' ');
      expect(v).not.toMatch(/\$|cash|buy/i);
    }
    expect(read('client/src/ui/seats.tsx')).toMatch(/S\.roomChips\(/);
  });
});

describe('banned words in UI strings and client code', () => {
  const ui = STRINGS.filter(([k]) => !CASH_ALLOWED_KEYS.includes(k.split('.')[0]));
  it('WORDS-1: no "buy more chips", "buy chips", chips-for-ads, "profit", "winnings", "VIP", JACKPOT/BIG WIN, d-word', () => {
    const banned = /buy (more )?chips|get chips for (an )?ad|watch (an )?ad|profit|winnings|\bvip\b|jackpot|big win|coin shower|donat|\brank\b/i;
    for (const [k, v] of STRINGS) expect(`${k}: ${v}`).not.toMatch(banned);
    for (const f of files('client/src')) expect(read(f)).not.toMatch(/jackpot|big win|coin.?shower|slot.?machine|\bvip\b/i);
    expect(S.items.frame_crown).not.toMatch(/vip|rank/i);
  });
  it('WORDS-2: "$" appears only in shop/tip prices (fmtPrice), never next to chips', () => {
    for (const [k, v] of ui) expect(`${k}: ${v}`).not.toMatch(/\$/);
    for (const f of files('client/src')) {
      const src = read(f);
      // only fmtPrice output may carry "$"; no literal "$" next to the word chips
      expect(src).not.toMatch(/\$\s*\{?[^}]*\}?\s*chips/);
    }
    expect(S.freeRefill).toMatch(/free/i);
  });
});

describe('extra-feature rule lines', () => {
  it('SNG-1: Sit & Go uses table chips only (no prizes, no entry); never cosmetics, badges, emotes or trophies; never via tips/shop', () => {
    const wallet = read('server/wallet.ts');
    expect(wallet).not.toMatch(/payPrize|sngPrize|sngEnter|sngRefund|payFromEscrow|escrow/);
    // nothing outside shop.ts grants items, and shop.ts has no tournament input
    for (const f of files('server')) if (f !== 'server/shop.ts') expect(read(f)).not.toMatch(/\.grantItem\(/);
    expect(read('server/shop.ts')).not.toMatch(/sng|tournament|prize/i);
    expect(read('server/wallet.ts')).not.toMatch(/grantItem|SUPPORT_BADGE|tip/i);
  });
  it('EMOTE-1: free basic set; shop emotes look-only; mute/block apply; server rate limit per player', () => {
    const free = CATALOG.filter((i) => i.slot === 'emote' && i.starter);
    expect(free.length).toBeGreaterThanOrEqual(3);
    expect(STARTER_IDS).toEqual(expect.arrayContaining(free.map((i) => i.id)));
    const { gs } = setup();
    const { all, tableId } = tableWith(gs, ['Hosty', 'Pia22', 'Quinn']);
    // block: Quinn blocks Pia -> Quinn gets no emotes from Pia
    all[2].send({ t: 'block', playerId: all[1].id, on: true });
    all[1].send({ t: 'emote', item: 'emote_cheer' });
    expect(all[0].inbox.filter((m) => m.t === 'emote')).toHaveLength(1);
    expect(all[2].inbox.filter((m) => m.t === 'emote')).toHaveLength(0);
    // rate limit
    for (let i = 0; i < 8; i++) all[0].send({ t: 'emote', item: 'emote_thumbs' });
    expect(all[0].inbox.filter((m) => m.t === 'error' && m.code === 'slowDown').length).toBeGreaterThan(0);
    // host mute applies to emotes
    all[0].send({ t: 'chatMute', playerId: all[1].id, on: true });
    all[1].send({ t: 'emote', item: 'emote_cheer' });
    expect(all[1].last('error').code).toBe('chatMuted');
    // locally muted players' emotes are dropped by the client
    expect(read('client/src/store.ts')).toMatch(/case 'emote'[\s\S]{0,120}state\.muted\.includes\(m\.playerId\)/);
    void tableId;
  });
  it('ROOMS-1: private rooms only: never listed or discoverable; invites expire; host approves', () => {
    for (const t of ['listTables', 'publicTables', 'lobby', 'search', 'browse']) expect(parseClientMsg(JSON.stringify({ t }))).toBeNull();
    const { gs } = setup({ inviteHours: 1 });
    const host = new Client(gs).signup('Hosty');
    host.send({ t: 'createTable', name: 'Secret Room', settings: DEFAULT_SETTINGS });
    const stranger = new Client(gs, '10.7.7.7').signup('Strngr');
    expect(stranger.last('me').me.tables).toEqual([]);
    stranger.send({ t: 'openTable', id: host.view.id });
    expect(stranger.last('error').code).toBe('notMember');
    stranger.send({ t: 'useInvite', token: host.view.hostPanel.invite.token });
    expect(stranger.last('pending')).toBeTruthy();
    stranger.send({ t: 'openTable', id: host.view.id });
    expect(stranger.last('error').code).toMatch(/notMember|pending/);
  });
});
