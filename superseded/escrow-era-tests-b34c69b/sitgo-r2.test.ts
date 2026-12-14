// Sit & Go round-2 fixes (Paul QA r1, pack 1839). Each describe block is named after Paul's item.
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Store } from '../../server/db.ts';
import { GameServer } from '../../server/game.ts';
import { walletId, issuerId, STARTING_CHIPS } from '../../server/wallet.ts';
import { ECONOMY } from '../../server/economy.ts';
import { rankByChips } from '../../server/sitgo.ts';
import { SNG_IDLE_HANDS, SNG_OVERTIME_LEVELS, SNG_LEVELS, prizeAmounts } from '../../shared/sitgo.ts';
import { S } from '../../shared/strings.ts';

const ROOT = join(import.meta.dirname, '../..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const files = (dir: string, re = /\.(ts|tsx)$/): string[] =>
  readdirSync(join(ROOT, dir)).flatMap((f) => {
    const p = join(dir, f);
    return statSync(join(ROOT, p)).isDirectory() ? files(p, re) : re.test(f) ? [p] : [];
  });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const servers: GameServer[] = [];
afterEach(() => servers.splice(0).forEach((s) => s.shutdown()));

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
    return undefined;
  }
  lastError() {
    return this.last('error')?.code;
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
  get chips(): number {
    return this.last('me').me.chips;
  }
}
async function until(fn: () => boolean, ms = 4000) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error('timeout waiting');
    await sleep(5);
  }
}
const bal = (gs: GameServer, c: Client) => gs.wallet.balance(walletId(c.id));

/** Host creates a Sit & Go; friends join by invite + approval. Nobody is seated yet. */
function sngLobby(gs: GameServer, names: string[], o: { seats?: number; entry?: number } = {}) {
  const host = new Client(gs, '10.0.9.1').signup(names[0]);
  host.send({ t: 'createSitGo', name: 'Friday Go', seats: o.seats ?? names.length, entry: o.entry ?? 500 });
  const tableId: string = host.view.id;
  const invite = host.view.hostPanel.invite;
  const others = names.slice(1).map((n, i) => {
    const c = new Client(gs, '10.0.9.' + (i + 2)).signup(n);
    c.send({ t: 'useInvite', token: invite.token });
    host.send({ t: 'approve', playerId: c.id, ok: true });
    c.send({ t: 'openTable', id: tableId });
    return c;
  });
  return { host, all: [host, ...others], tableId, room: (): any => gs.rooms.get(tableId)! };
}
function seatAll(all: Client[]) {
  all.forEach((c, i) => c.send({ t: 'sit', seat: i }));
}
/** Everyone shoves or calls: each hand ends with busts, so a Sit & Go finishes quickly. */
async function playToFinish(room: () => any, all: Client[], ms = 60000) {
  const end = Date.now() + ms;
  while (room().sng.status !== 'finished') {
    if (Date.now() > end) throw new Error('Sit & Go did not finish: ' + JSON.stringify(room().sng.finish));
    for (const c of all) {
      const v = c.view;
      const L = v?.me?.legal;
      if (!L || v.hand?.toAct !== v.me.seat) continue;
      if (L.canRaise) c.send({ t: 'act', action: 'raise', amount: L.maxRaiseTo, hand: v.handNo });
      else if (L.canCall) c.send({ t: 'act', action: 'call', hand: v.handNo });
      else c.send({ t: 'act', action: 'check', hand: v.handNo });
    }
    await sleep(4);
  }
}
const walletOwnersPerTx = (store: Store) =>
  store.all<{ tx_id: number; n: number }>(
    `SELECT e.tx_id, COUNT(DISTINCT a.owner) AS n FROM ledger_entries e JOIN accounts a ON a.id = e.account_id WHERE a.kind IN ('wallet','seat') GROUP BY e.tx_id`,
  );


const TERMS_DRAFT =
  'Play money only. Chips have no cash value and can’t be bought, sold, cashed out, or exchanged for money or anything of value. Chips move between players only through play at a table, including Sit & Go prizes, which are paid in chips. No real-money gambling.';
const sngRow = (store: Store, tableId: string) => JSON.parse(store.get<any>('SELECT state FROM sitgo WHERE table_id = ?', tableId).state);
const escrowBal = (gs: GameServer, tableId: string) => gs.wallet.balance(`escrow:sng:${tableId}`);
const allStrings = (o: any): string[] =>
  typeof o === 'string' ? [o] : typeof o === 'function' ? [String(o(1234, 5678, 'X', 3, 2))] : o && typeof o === 'object' ? Object.values(o).flatMap(allStrings) : [];

describe('Paul r1 MUST-FIX 1: terms text true after Sit & Go', () => {
  it('termsBody[0] is the DRAFT wording (pending Woody), curly apostrophe, keeps "no cash value"', () => {
    expect(S.termsBody[0]).toBe(TERMS_DRAFT);
    expect(S.termsBody[0]).toMatch(/no cash value/);
    expect(S.termsBody[0]).not.toMatch(/'/);
  });
  it('no user-facing string still claims chips cannot be transferred or won as prizes', () => {
    for (const v of allStrings(S)) expect(v).not.toMatch(/transferred|won as prizes|can’t be moved between players/i);
    expect(read('README.md')).not.toMatch(/transferred|won as prizes/i);
  });
});

describe('Paul r1 S5 (HIGH): a Sit & Go always ends', () => {
  it('SNG-F8: 3 players, all offline: cancelled after SNG_IDLE_HANDS hands, every entry returned from the escrow, no more hands', async () => {
    const { gs, store } = setup({ sngAwayActMs: 2, graceMs: 20 });
    const { all, room, tableId } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22'], { entry: 500 });
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    const firstHand = room().table.handNo;
    for (const c of all) gs.disconnect(c.conn);
    await until(() => room().sng.status !== 'running', 20000);
    const sng = room().sng;
    expect(sng.status).toBe('cancelled');
    expect(sng.endReason).toBe('idle');
    expect(SNG_IDLE_HANDS).toBe(10);
    expect(room().table.handNo - firstHand + 1).toBeGreaterThanOrEqual(SNG_IDLE_HANDS);
    for (const c of all) expect(bal(gs, c)).toBe(STARTING_CHIPS);
    expect(escrowBal(gs, tableId)).toBe(0);
    expect(sngRow(store, tableId).status).toBe('cancelled');
    for (const r of store.all<any>("SELECT balance FROM accounts WHERE kind = 'seat' AND id LIKE ?", `seat:${tableId}:%`)) expect(r.balance).toBe(0);
    expect(store.all<any>("SELECT kind FROM ledger_tx WHERE kind = 'sngRefund'").length).toBe(3);
    expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
    const hn = room().table.handNo;
    await sleep(200);
    expect(room().table.handNo).toBe(hn);
    expect(room().running).toBe(false);
    // the entrants are free again
    expect(store.all<any>('SELECT 1 FROM seats WHERE table_id = ?', tableId).length).toBe(0);
  }, 30000);
  it('SNG-F8: one player still acting resets the count: two offline + one playing keeps running past SNG_IDLE_HANDS hands', async () => {
    const { gs } = setup({ sngAwayActMs: 2, graceMs: 20 });
    const { all, room } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22'], { entry: 500 });
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    const firstHand = room().table.handNo;
    gs.disconnect(all[1].conn);
    gs.disconnect(all[2].conn);
    const end = Date.now() + 20000;
    while (room().table.handNo - firstHand < SNG_IDLE_HANDS + 4 && Date.now() < end && room().sng.status === 'running') {
      const v = all[0].view;
      const L = v?.me?.legal;
      if (L && v.hand?.toAct === v.me.seat) all[0].send({ t: 'act', action: L.canCheck ? 'check' : 'fold', hand: v.handNo });
      await sleep(3);
    }
    expect(room().table.handNo - firstHand).toBeGreaterThanOrEqual(SNG_IDLE_HANDS + 4);
    expect(room().sng.status).toBe('running');
    expect(room().sng.idleHands).toBeLessThan(SNG_IDLE_HANDS);
  }, 30000);
  it('SNG-F9: overtime cap: after the last level has run SNG_OVERTIME_LEVELS level lengths, places by chip count, paid by the table', async () => {
    const { gs, store } = setup({ sngLevelMs: 30 });
    const { all, room, tableId } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22', 'Cal22'], { entry: 1000 });
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    // everybody folds (or checks when free): nobody busts, so only the cap can end it
    const end = Date.now() + 20000;
    let sawEndIn = false;
    while (room().sng.status === 'running' && Date.now() < end) {
      for (const c of all) {
        const v = c.view;
        const L = v?.me?.legal;
        if (v?.sng?.endInMs != null) sawEndIn = true;
        if (L && v.hand?.toAct === v.me.seat) c.send({ t: 'act', action: L.canCheck ? 'check' : 'fold', hand: v.handNo });
      }
      await sleep(3);
    }
    const sng = room().sng;
    expect(sng.status).toBe('finished');
    expect(sng.endReason).toBe('timeCap');
    expect(sng.level).toBe(SNG_LEVELS.length - 1);
    expect(sawEndIn).toBe(true);
    expect(Date.now()).toBeGreaterThanOrEqual(0);
    expect(sng.endsAt).toBeGreaterThan(0);
    // places 1..4 by the stacks at the end of the last hand (more chips higher, tie -> lower seat)
    const last = store.hands(tableId, 1)[0] as any;
    const expected = rankByChips(last.players.map((p: any) => ({ playerId: p.id, stack: p.end, seat: p.seat })).filter((p: any) => p.stack > 0));
    for (const e of expected) expect(sng.finish.find((f: any) => f.playerId === e.playerId).place).toBe(e.place);
    expect(sng.finish.map((f: any) => f.place).sort()).toEqual([1, 2, 3, 4]);
    const [p1, p2] = prizeAmounts(4, 1000);
    const byPlace = (n: number) => all.find((c) => c.id === sng.finish.find((f: any) => f.place === n).playerId)!;
    expect(bal(gs, byPlace(1))).toBe(STARTING_CHIPS - 1000 + p1);
    expect(bal(gs, byPlace(2))).toBe(STARTING_CHIPS - 1000 + p2);
    expect(bal(gs, byPlace(3))).toBe(STARTING_CHIPS - 1000);
    expect(escrowBal(gs, tableId)).toBe(0);
    expect(sngRow(store, tableId)).toMatchObject({ status: 'finished', paid: true, endReason: 'timeCap' });
    expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
    expect(all[0].view.sng.endReason).toBe('timeCap');
    expect(SNG_OVERTIME_LEVELS).toBe(2);
  }, 30000);
  it('rankByChips: more chips higher; equal chips -> lower seat higher', () => {
    expect(rankByChips([{ playerId: 'a', stack: 100, seat: 3 }, { playerId: 'b', stack: 900, seat: 1 }, { playerId: 'c', stack: 100, seat: 0 }])).toEqual([
      { playerId: 'b', place: 1 },
      { playerId: 'c', place: 2 },
      { playerId: 'a', place: 3 },
    ]);
  });
});

describe('Paul r1 S1: refunds respect the 100,000 cap', () => {
  it('enter at 100,000, claim daily, leave: balance stays at 100,000; the clipped part goes to the sink with a ledger tx', () => {
    const { gs, store } = setup();
    const { all, tableId } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22'], { entry: 2000 });
    const p = all[1];
    gs.wallet.transfer('grant', 'test top-up', 'test', null, issuerId('grant'), walletId(p.id), ECONOMY.maxChipBalance - STARTING_CHIPS);
    expect(bal(gs, p)).toBe(100000);
    p.send({ t: 'sit', seat: 1 });
    expect(bal(gs, p)).toBe(98000);
    p.send({ t: 'claimDaily' });
    expect(bal(gs, p)).toBe(100000);
    p.send({ t: 'stand' });
    expect(bal(gs, p)).toBe(100000);
    expect(escrowBal(gs, tableId)).toBe(0);
    const clip = store.all<any>("SELECT reason FROM ledger_tx WHERE kind = 'sngClip'");
    expect(clip.length).toBe(1);
    expect(clip[0].reason).toMatch(/entry returned clipped at cap 100000: 2000/);
    expect(gs.wallet.balance(issuerId('sngclip'))).toBe(2000);
    expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
  });
  it('part of a refund fits: credited up to the cap, the rest clipped (host cancel)', () => {
    const { gs } = setup();
    const { all, tableId } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22'], { entry: 2000 });
    const p = all[1];
    gs.wallet.transfer('grant', 'test top-up', 'test', null, issuerId('grant'), walletId(p.id), ECONOMY.maxChipBalance - STARTING_CHIPS - 500);
    p.send({ t: 'sit', seat: 1 });
    gs.wallet.transfer('grant', 'test top-up', 'test', null, issuerId('grant'), walletId(p.id), 1500);
    expect(bal(gs, p)).toBe(99000);
    all[0].send({ t: 'endSession' });
    expect(bal(gs, p)).toBe(100000);
    expect(gs.wallet.balance(issuerId('sngclip'))).toBe(1000);
    expect(escrowBal(gs, tableId)).toBe(0);
    const refund = gs.wallet.ledgerFor(walletId(p.id)).find((x) => x.kind === 'sngRefund')!;
    expect(refund.delta).toBe(1000);
    expect(refund.reason).toMatch(/clipped 1000 at cap 100000/);
    expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
  });
  it('the escrow credit fails closed on bad input', () => {
    const { gs } = setup();
    const { all, tableId } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22'], { entry: 500 });
    all[1].send({ t: 'sit', seat: 1 });
    const esc = `escrow:sng:${tableId}`;
    for (const amt of [0, -1, 1.5, NaN, '500' as any, null as any]) expect(() => gs.wallet.sngRefund(esc, tableId, all[1].id, amt)).toThrow(/badAmount/);
    expect(() => gs.wallet.sngRefund(esc, tableId, all[1].id, 501)).toThrow(/insufficientChips/);
    expect(() => gs.wallet.sngRefund('wallet:PLAY:' + all[2].id, tableId, all[1].id, 1)).toThrow(/badRef/);
    expect(() => gs.wallet.sngRefund(esc, tableId, 'nobody', 1)).toThrow(/noAccount/);
    expect(() => gs.wallet.payFromEscrow(esc, tableId, undefined as any, 1)).toThrow(/badRef/);
    expect(escrowBal(gs, tableId)).toBe(500);
    expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
  });
});

describe('Paul r1 S2: finish and payout are one transaction; recovery pays a finished-unpaid tournament once', () => {
  it('a crash in the middle of the payout leaves nothing half done; the restart returns every entry once', async () => {
    const store = new Store(':memory:');
    const a = setup({}, store);
    const { all, room, tableId } = sngLobby(a.gs, ['Hosty', 'Ann22', 'Ben22', 'Cal22'], { entry: 500 });
    seatAll(all);
    // simulated crash: the 2nd prize credit throws (1st already posted inside the same transaction)
    const real = a.gs.wallet.payFromEscrow.bind(a.gs.wallet);
    let calls = 0;
    (a.gs.wallet as any).payFromEscrow = (...args: [string, string, string, number]) => {
      if (++calls === 2) throw new Error('simulated crash between the steps');
      return real(...args);
    };
    const end = Date.now() + 60000;
    while (calls < 2 && Date.now() < end) {
      for (const c of all) {
        const v = c.view;
        const L = v?.me?.legal;
        if (!L || v.hand?.toAct !== v.me.seat) continue;
        if (L.canRaise) c.send({ t: 'act', action: 'raise', amount: L.maxRaiseTo, hand: v.handNo });
        else if (L.canCall) c.send({ t: 'act', action: 'call', hand: v.handNo });
        else c.send({ t: 'act', action: 'check', hand: v.handNo });
      }
      await sleep(4);
    }
    expect(calls).toBe(2);
    // nothing of the end was saved: still 'running' in the DB, no prize in the ledger, the whole pool still in the escrow
    expect(sngRow(store, tableId).status).toBe('running');
    expect(store.all<any>("SELECT 1 FROM ledger_tx WHERE kind IN ('sngPrize','sngClip')").length).toBe(0);
    expect(escrowBal(a.gs, tableId)).toBe(2000);
    for (const c of all) expect(bal(a.gs, c)).toBe(STARTING_CHIPS - 500);
    expect(room().running).toBe(false);
    expect(a.gs.wallet.audit()).toEqual({ ok: true, problems: [] });
    a.gs.shutdown();
    const b = setup({}, store);
    for (const c of all) expect(b.gs.wallet.balance(walletId(c.id))).toBe(STARTING_CHIPS);
    expect(escrowBal(b.gs, tableId)).toBe(0);
    expect(sngRow(store, tableId).status).toBe('cancelled');
    b.gs.shutdown();
    const c2 = setup({}, store);
    for (const c of all) expect(c2.gs.wallet.balance(walletId(c.id))).toBe(STARTING_CHIPS);
    expect(c2.gs.wallet.audit()).toEqual({ ok: true, problems: [] });
  }, 70000);
  it('a tournament saved finished but unpaid (old two-step crash) is paid on restart, exactly once', async () => {
    const store = new Store(':memory:');
    const a = setup({}, store);
    const { all, tableId } = sngLobby(a.gs, ['Hosty', 'Ann22', 'Ben22', 'Cal22'], { entry: 250 });
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    a.gs.shutdown();
    // what b3a5f13 could leave behind: status saved as finished, then the process died before the payout
    const st = sngRow(store, tableId);
    st.status = 'finished';
    st.finish = all.map((c, i) => ({ playerId: c.id, name: c.id, place: 4 - i, prize: 0, clipped: 0 }));
    st.paid = false;
    store.saveSitgo(tableId, st);
    const b = setup({}, store);
    const [p1, p2] = prizeAmounts(4, 250);
    expect(b.gs.wallet.balance(walletId(all[3].id))).toBe(STARTING_CHIPS - 250 + p1);
    expect(b.gs.wallet.balance(walletId(all[2].id))).toBe(STARTING_CHIPS - 250 + p2);
    expect(b.gs.wallet.balance(walletId(all[1].id))).toBe(STARTING_CHIPS - 250);
    expect(escrowBal(b.gs, tableId)).toBe(0);
    expect(sngRow(store, tableId)).toMatchObject({ status: 'finished', paid: true });
    expect(b.gs.wallet.audit()).toEqual({ ok: true, problems: [] });
    b.gs.shutdown();
    // a second restart, and a forced "unpaid" flag with the payout already in the ledger: never paid twice
    const again = sngRow(store, tableId);
    again.paid = false;
    store.saveSitgo(tableId, again);
    const c = setup({}, store);
    expect(c.gs.wallet.balance(walletId(all[3].id))).toBe(STARTING_CHIPS - 250 + p1);
    expect(c.gs.wallet.balance(walletId(all[2].id))).toBe(STARTING_CHIPS - 250 + p2);
    expect(store.all<any>("SELECT 1 FROM ledger_tx WHERE kind = 'sngPrize'").length).toBe(2);
    expect(sngRow(store, tableId)).toMatchObject({ status: 'finished', paid: true });
    expect(c.gs.wallet.audit()).toEqual({ ok: true, problems: [] });
  });
  it('a finished-unpaid state with bad places is refused (fail closed): nothing moves, the escrow stays held', async () => {
    const store = new Store(':memory:');
    const a = setup({}, store);
    const { all, tableId } = sngLobby(a.gs, ['Hosty', 'Ann22', 'Ben22'], { entry: 500 });
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    a.gs.shutdown();
    const st = sngRow(store, tableId);
    st.status = 'finished';
    st.finish = all.map((c) => ({ playerId: c.id, name: c.id, place: 1, prize: 0, clipped: 0 })); // three 1st places
    st.paid = false;
    store.saveSitgo(tableId, st);
    const b = setup({}, store);
    for (const c of all) expect(b.gs.wallet.balance(walletId(c.id))).toBe(STARTING_CHIPS - 500);
    expect(escrowBal(b.gs, tableId)).toBe(1500);
    expect(sngRow(store, tableId).paid).toBe(false);
    expect(b.gs.wallet.audit()).toEqual({ ok: true, problems: [] });
  });
});

describe('Paul r1 S4: going away after the turn timer is armed', () => {
  it('the turn is played SNG away time after the grace ends, not after the full 30 s', async () => {
    const { gs } = setup({ graceMs: 150, sngAwayActMs: 50 });
    const { all, room } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    await sleep(30); // the timer for the first player is armed now
    const seat = room().table.hand.toAct;
    const who = all.find((c) => c.view.me.seat === seat)!;
    const hand = room().table.handNo;
    const nActs = room().table.hand.actions.length;
    expect(room().turnDeadline - Date.now()).toBeGreaterThan(25000);
    const t0 = Date.now();
    gs.disconnect(who.conn);
    expect(room().turnDeadline - t0).toBeLessThanOrEqual(150 + 50 + 5);
    await until(() => room().table.handNo !== hand || room().table.hand.actions.length > nActs, 3000);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(150);
    expect(Date.now() - t0).toBeLessThan(3000);
  });
  it('coming back before the grace ends gives the normal turn time back (never cut it)', async () => {
    const { gs } = setup({ graceMs: 150, sngAwayActMs: 50 });
    const { all, room, tableId } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    await sleep(30);
    const seat = room().table.hand.toAct;
    const who = all.find((c) => c.view.me.seat === seat)!;
    const full = room().turnFullDeadline;
    gs.disconnect(who.conn);
    expect(room().turnDeadline).toBeLessThan(full);
    const back = new Client(gs, '10.0.9.50');
    back.send({ t: 'hello', token: who.token });
    back.send({ t: 'openTable', id: tableId });
    expect(room().turnDeadline).toBe(full);
    const n = room().table.hand.actions.length;
    await sleep(400);
    expect(room().table.hand.actions.length).toBe(n);
    expect(room().table.hand.toAct).toBe(seat);
  });
  it('re-timing is gated to running Sit & Gos only (source check; cash-table timers untouched)', () => {
    expect(read('server/game.ts')).toMatch(/if \(!room\.sng \|\| room\.sng\.status !== 'running'/);
  });
});

describe('Paul r1 minor: stats label', () => {
  it('the gross prize total is labelled as prize chips, not "chips won"', () => {
    expect(S.statsChipsWon).toBe('Sit & Go prize chips');
    expect(allStrings(S).some((v) => /chips won/i.test(v))).toBe(false);
  });
});

describe('Paul r1 hardening (non-blocking): payout guard and paused notice', () => {
  it('(a) sngPayState: a finish entry for a player who is not an entrant fails closed: nothing paid, escrow untouched', async () => {
    const { gs, store } = setup();
    const { all, room, tableId } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22'], { entry: 500 });
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    const r = room();
    const cur = r.sng;
    const outsider = new Client(gs, '10.0.9.99').signup('Outsider9');
    const before = all.map((c) => bal(gs, c));
    const outsiderBefore = bal(gs, outsider);
    r.sng = {
      ...structuredClone(cur),
      status: 'finished',
      // three places 1..3 for three entrants, unique ids, but place 1 is someone who never entered
      finish: [
        { playerId: outsider.id, name: 'Outsider9', place: 1, prize: 0, clipped: 0 },
        { playerId: all[1].id, name: 'Ann22', place: 2, prize: 0, clipped: 0 },
        { playerId: all[2].id, name: 'Ben22', place: 3, prize: 0, clipped: 0 },
      ],
    };
    expect(() => gs.sngPayout(r)).toThrow(/badPlaces/);
    expect(escrowBal(gs, tableId)).toBe(1500);
    expect(store.all<any>("SELECT 1 FROM ledger_tx WHERE kind IN ('sngPrize','sngClip')").length).toBe(0);
    expect(bal(gs, outsider)).toBe(outsiderBefore);
    expect(all.map((c) => bal(gs, c))).toEqual(before);
    // the same finish with only entrants passes the guard (and pays once)
    r.sng.finish[0] = { playerId: all[0].id, name: 'Hosty', place: 1, prize: 0, clipped: 0 };
    gs.sngPayout(r);
    expect(escrowBal(gs, tableId)).toBe(0);
    expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
  });

  it('(b) a payout that throws: tournament paused, escrow intact, logged, every entrant gets the paused notice and sees it in the bar', async () => {
    const logs: any[][] = [];
    const { gs, store } = setup({ log: (...a: any[]) => logs.push(a) });
    const { all, room, tableId } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22', 'Cal22'], { entry: 500 });
    seatAll(all);
    const real = gs.wallet.payFromEscrow.bind(gs.wallet);
    let calls = 0;
    (gs.wallet as any).payFromEscrow = (...args: [string, string, string, number]) => {
      if (++calls === 2) throw new Error('simulated payout failure');
      return real(...args);
    };
    const end = Date.now() + 60000;
    while (calls < 2 && Date.now() < end) {
      for (const c of all) {
        const v = c.view;
        const L = v?.me?.legal;
        if (!L || v.hand?.toAct !== v.me.seat) continue;
        if (L.canRaise) c.send({ t: 'act', action: 'raise', amount: L.maxRaiseTo, hand: v.handNo });
        else if (L.canCall) c.send({ t: 'act', action: 'call', hand: v.handNo });
        else c.send({ t: 'act', action: 'check', hand: v.handNo });
      }
      await sleep(4);
    }
    expect(calls).toBe(2);
    expect(room().sngPaused).toBe(true);
    expect(room().running).toBe(false);
    // escrow intact, nothing paid, still 'running' in the DB (the restart returns the entries)
    expect(escrowBal(gs, tableId)).toBe(2000);
    expect(store.all<any>("SELECT 1 FROM ledger_tx WHERE kind IN ('sngPrize','sngClip')").length).toBe(0);
    expect(sngRow(store, tableId).status).toBe('running');
    // logged with the escrow balance
    const paused = logs.find((l) => l[0] === 'sit and go paused');
    expect(paused, 'paused log line').toBeTruthy();
    expect(paused![1]).toBe(tableId);
    expect(paused![2]).toMatchObject({ what: 'payout', escrow: 2000, entrants: 4 });
    // every entrant: a notice now and the paused line in the table view
    for (const c of all) {
      expect(c.inbox.some((m) => m.t === 'notice' && m.code === 'sngPaused'), `notice to ${c.id}`).toBe(true);
      expect(c.view.sng.paused).toBe(true);
    }
    expect(S.sng.paused).toMatch(/paused/i);
    expect(S.sng.paused).toMatch(/safe/);
    expect(S.sng.paused).toMatch(/restart/);
    expect(S.sng.paused).not.toMatch(/\$|jackpot|big win|\bvip\b/i);
    expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
  }, 70000);
});
