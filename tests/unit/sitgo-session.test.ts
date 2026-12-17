// Sit & Go uses table (SESSION) chips only (Woody's decision, option c): no daily chip is ever debited or credited, and no persistent
// balance changes, on any path. Each test is named by the behaviour it proves.
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Store } from '../../server/db.ts';
import { Wallet, walletId, seatId, roomIssuerId, issuerId, STARTING_CHIPS } from '../../server/wallet.ts';
import { personalStats } from '../../server/stats.ts';
import { SNG_STACK, SNG_IDLE_HANDS } from '../../shared/sitgo.ts';
import { S } from '../../shared/strings.ts';
import { DEFAULT_SETTINGS } from '../../server/engine/settings.ts';
import { servers, setup, Client, until, sleep, bal, sngLobby, seatAll, playToFinish } from './sng-helpers.ts';

afterEach(() => servers.splice(0).forEach((s) => s.shutdown()));
const ROOT = join(import.meta.dirname, '../..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

/** Everything persistent about daily chips: every PLAY ledger tx and every PLAY account balance. Must not change during a Sit & Go. */
const dailySnap = (store: Store) => ({
  txs: store.all<any>("SELECT id, kind, reason, ref FROM ledger_tx WHERE currency = 'PLAY' ORDER BY id"),
  balances: store.all<any>("SELECT id, balance FROM accounts WHERE currency = 'PLAY' ORDER BY id"),
  entries: store.all<any>("SELECT e.tx_id, e.account_id, e.delta FROM ledger_entries e WHERE e.currency = 'PLAY' ORDER BY e.tx_id, e.account_id, e.delta"),
});
const sngRow = (store: Store, tableId: string) => JSON.parse(store.get<any>('SELECT state FROM sitgo WHERE table_id = ?', tableId).state);
/** Table-chip books of one table: its issuer and seat accounts. They must net to zero and hold nothing once the table has closed. */
const tableBooks = (store: Store, tableId: string) => {
  const rows = store.all<any>("SELECT id, balance, currency FROM accounts WHERE id LIKE ? OR id LIKE ?", `seat:${tableId}:%`, `issuer:room:${tableId}:%`);
  return { rows, net: rows.reduce((s, r) => s + Number(r.balance), 0), seatsHeld: rows.filter((r) => r.id.startsWith('seat:')).reduce((s, r) => s + Number(r.balance), 0) };
};
/** Plays every hand with all-in / call so a Sit & Go finishes; stops as soon as stop() is true. */
async function playUntil(room: () => any, all: Client[], stop: () => boolean, ms = 60000) {
  const end = performance.now() + ms;
  while (!stop()) {
    if (performance.now() > end) throw new Error('timeout in playUntil');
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
  void room;
}

describe('daily balance unchanged: enter', () => {
  it('entering a Sit & Go changes no PLAY ledger row and no daily balance, for any seat or any entrant', () => {
    const { gs, store } = setup();
    const { all, room } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    const before = dailySnap(store);
    seatAll(all);
    expect(dailySnap(store)).toEqual(before);
    for (const c of all) expect(bal(gs, c)).toBe(STARTING_CHIPS);
    for (const c of all) expect(gs.wallet.balance(seatId(room().id, room().session, c.id))).toBe(SNG_STACK);
  });
});

describe('daily balance unchanged: bust and win', () => {
  it('the busted players and the winner all end with exactly the daily chips they started with, and no PLAY row was written', async () => {
    const { gs, store } = setup();
    const { all, room, tableId } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22', 'Cal22']);
    const before = dailySnap(store);
    seatAll(all);
    await playToFinish(room, all);
    const places = room().sng.finish.map((f: any) => f.place).sort();
    expect(places).toEqual([1, 2, 3, 4]);
    expect(dailySnap(store)).toEqual(before);
    for (const c of all) expect(bal(gs, c)).toBe(STARTING_CHIPS);
    expect(tableBooks(store, tableId).seatsHeld).toBe(0);
    expect(tableBooks(store, tableId).net).toBe(0);
  }, 70000);
});

describe('daily balance unchanged: idle cancel', () => {
  it('idle-cancel after SNG_IDLE_HANDS hands with nobody acting leaves every daily balance and the PLAY ledger untouched', async () => {
    const { gs, store } = setup({ sngAwayActMs: 2, graceMs: 20 });
    const { all, room, tableId } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    const before = dailySnap(store);
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    for (const c of all) gs.disconnect(c.conn);
    await until(() => room().sng.status !== 'running', 20000);
    expect(room().sng).toMatchObject({ status: 'cancelled', endReason: 'idle' });
    expect(SNG_IDLE_HANDS).toBe(10);
    expect(dailySnap(store)).toEqual(before);
    expect(sngRow(store, tableId).status).toBe('cancelled');
    expect(tableBooks(store, tableId).seatsHeld).toBe(0);
    expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
  }, 30000);
});

describe('daily balance unchanged: overtime finish', () => {
  it('the overtime cap places by table-chip count and changes no daily balance', async () => {
    const { gs, store } = setup({ sngLevelMs: 30 });
    const { all, room, tableId } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22', 'Cal22']);
    const before = dailySnap(store);
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    const end = performance.now() + 20000;
    while (room().sng.status === 'running' && performance.now() < end) {
      for (const c of all) {
        const v = c.view;
        const L = v?.me?.legal;
        if (L && v.hand?.toAct === v.me.seat) c.send({ t: 'act', action: L.canCheck ? 'check' : 'fold', hand: v.handNo });
      }
      await sleep(3);
    }
    expect(room().sng).toMatchObject({ status: 'finished', endReason: 'timeCap' });
    expect(room().sng.finish.map((f: any) => f.place).sort()).toEqual([1, 2, 3, 4]);
    expect(dailySnap(store)).toEqual(before);
    expect(tableBooks(store, tableId).seatsHeld).toBe(0);
  }, 30000);
});

/** Plays a 4-player Sit & Go until the end-of-tournament transaction has been tried `tries` times; the Nth table-chip reset throws. */
async function finishWithFailure(opts: any, store: Store) {
  const { gs } = setup(opts, store);
  const { all, room, tableId } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22', 'Cal22']);
  seatAll(all);
  const real = gs.wallet.resetRoomChips.bind(gs.wallet);
  let calls = 0;
  (gs.wallet as any).resetRoomChips = (...a: [string, number, string]) => {
    if (++calls === 2) throw new Error('simulated failure at the end of the tournament');
    return real(...a);
  };
  await playUntil(room, all, () => calls >= 2);
  return { gs, all, room, tableId, calls: () => calls };
}

describe('daily balance unchanged: payout (finish) failure', () => {
  it('a failure in the middle of the finish rolls everything back, pauses the tournament, tells every entrant, and no daily balance or PLAY row changes', async () => {
    const logs: any[][] = [];
    const store = new Store(':memory:');
    const before0 = () => dailySnap(store);
    const f = await finishWithFailure({ log: (...a: any[]) => logs.push(a) }, store);
    const before = before0();
    expect(f.calls()).toBe(2);
    expect(f.room().sngPaused).toBe(true);
    expect(f.room().running).toBe(false);
    expect(sngRow(store, f.tableId).status).toBe('running'); // nothing saved: the whole end was one transaction
    expect(store.all<any>("SELECT 1 FROM ledger_tx WHERE kind LIKE 'sng%'").length).toBe(0);
    for (const c of f.all) expect(bal(f.gs, c)).toBe(STARTING_CHIPS);
    expect(dailySnap(store)).toEqual(before);
    const paused = logs.find((l) => l[0] === 'sit and go paused');
    expect(paused![2]).toMatchObject({ what: 'finish', entrants: 4 });
    expect(logs.some((l) => l[0] === 'sit and go finish failed')).toBe(true);
    for (const c of f.all) {
      expect(c.inbox.some((m: any) => m.t === 'notice' && m.code === 'sngPaused'), `notice to ${c.id}`).toBe(true);
      expect(c.view.sng.paused).toBe(true);
    }
    expect(S.sng.paused).toMatch(/paused/i);
    expect(S.sng.paused).toMatch(/daily chips were not used/);
    expect(f.gs.wallet.audit()).toEqual({ ok: true, problems: [] });
  }, 70000);
  it('a failure while the idle cancel resets the table also pauses and changes no daily chip', async () => {
    const logs: any[][] = [];
    const { gs, store } = setup({ sngAwayActMs: 2, graceMs: 20, log: (...a: any[]) => logs.push(a) });
    const { all, room } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    const before = dailySnap(store);
    (gs.wallet as any).resetRoomChips = () => {
      throw new Error('simulated failure in the idle cancel');
    };
    for (const c of all) gs.disconnect(c.conn);
    await until(() => room().sngPaused === true, 20000);
    expect(logs.some((l) => l[0] === 'sit and go idle cancel failed')).toBe(true);
    expect(dailySnap(store)).toEqual(before);
    for (const c of all) expect(bal(gs, c)).toBe(STARTING_CHIPS);
  }, 30000);
});

describe('daily balance unchanged: restart recovery', () => {
  it('a crash in the middle of the finish and the restart after it close the tournament as cancelled with every daily balance untouched', async () => {
    const store = new Store(':memory:');
    const f = await finishWithFailure({}, store);
    const ids = f.all.map((c) => c.id);
    const before = dailySnap(store);
    f.gs.shutdown();
    const b = setup({}, store);
    expect(dailySnap(store)).toEqual(before);
    for (const id of ids) expect(b.gs.wallet.balance(walletId(id))).toBe(STARTING_CHIPS);
    expect(sngRow(store, f.tableId).status).toBe('cancelled');
    expect(tableBooks(store, f.tableId).seatsHeld).toBe(0);
    b.gs.shutdown();
    const c2 = setup({}, store); // second restart: still nothing
    expect(dailySnap(store)).toEqual(before);
    expect(c2.gs.wallet.audit()).toEqual({ ok: true, problems: [] });
  }, 70000);
  it('restart while registering (some seated) closes it and changes no daily chip', () => {
    const store = new Store(':memory:');
    const a = setup({}, store);
    const { all, tableId } = sngLobby(a.gs, ['Hosty', 'Ann22', 'Ben22']);
    all[0].send({ t: 'sit', seat: 0 });
    all[1].send({ t: 'sit', seat: 1 });
    const before = dailySnap(store);
    a.gs.shutdown();
    const b = setup({}, store);
    expect(dailySnap(store)).toEqual(before);
    expect(sngRow(store, tableId).status).toBe('cancelled');
    expect(tableBooks(store, tableId).seatsHeld).toBe(0);
  });
  it('an escrow account left by an older build is logged and left exactly as it is: nobody is credited from it', () => {
    const store = new Store(':memory:');
    const a = setup({}, store);
    const { all, tableId } = sngLobby(a.gs, ['Hosty', 'Ann22', 'Ben22']);
    seatAll(all);
    // an old build's escrow: a PLAY issuer-kind account holding the entries (planted the way the old code made it)
    a.gs.wallet.ensureAccount(`escrow:sng:${tableId}`, 'system', 'issuer', 'PLAY');
    a.gs.wallet.transfer('sngEntry', 'Sit & Go entry', all[0].id, tableId, walletId(all[0].id), `escrow:sng:${tableId}`, 500);
    const logs: any[][] = [];
    const before = dailySnap(store);
    a.gs.shutdown();
    setup({ log: (...x: any[]) => logs.push(x) }, store);
    expect(dailySnap(store)).toEqual(before);
    expect(store.get<any>('SELECT balance FROM accounts WHERE id = ?', `escrow:sng:${tableId}`).balance).toBe(500);
    expect(logs.some((l) => /old escrow account left untouched/.test(String(l[0])) && l[1] === `escrow:sng:${tableId}`)).toBe(true);
  });
});

describe('Sit & Go chips cannot reach daily chips or a cash table', () => {
  it('the wallet refuses a transfer from a Sit & Go seat to a daily wallet, to a daily issuer, or to a seat at any other table', () => {
    const store = new Store(':memory:');
    const w = new Wallet(store);
    w.openPlayer('p1');
    w.grantRoomChips('SNG1', 1, 'p1', SNG_STACK, 'sit');
    w.grantRoomChips('CASH1', 1, 'p1', 5000, 'sit');
    const sng = seatId('SNG1', 1, 'p1');
    expect(() => w.transfer('x', 'x', 'p1', null, sng, walletId('p1'), 100)).toThrow(/currencyMismatch/);
    expect(() => w.transfer('x', 'x', 'p1', null, walletId('p1'), sng, 100)).toThrow(/currencyMismatch/);
    expect(() => w.transfer('x', 'x', 'p1', null, sng, issuerId('daily'), 100)).toThrow(/noAccount|currencyMismatch/);
    expect(() => w.transfer('x', 'x', 'p1', null, sng, seatId('CASH1', 1, 'p1'), 100)).toThrow(/crossTable/);
    expect(() => w.transfer('x', 'x', 'p1', null, seatId('CASH1', 1, 'p1'), sng, 100)).toThrow(/crossTable/);
    expect(() => w.transfer('x', 'x', 'p1', null, sng, roomIssuerId('CASH1', 1), 100)).toThrow(/crossTable/);
    expect(() => w.transfer('x', 'x', 'p1', null, roomIssuerId('SNG1', 1), seatId('CASH1', 1, 'p1'), 100)).toThrow(/crossTable/);
    // a stack from an earlier session of the same table cannot be carried into the next session either
    w.grantRoomChips('SNG1', 2, 'p1', 10, 'sit');
    expect(() => w.transfer('x', 'x', 'p1', null, sng, seatId('SNG1', 2, 'p1'), 100)).toThrow(/crossTable/);
    // and a transfer to another player's seat at the same table is still refused (no player-to-player moves outside a hand)
    w.openPlayer('p2');
    w.grantRoomChips('SNG1', 1, 'p2', SNG_STACK, 'sit');
    expect(() => w.transfer('x', 'x', 'p1', null, sng, seatId('SNG1', 1, 'p2'), 100)).toThrow(/noPlayerTransfers/);
    expect(w.balance(sng)).toBe(SNG_STACK);
    expect(w.balance(walletId('p1'))).toBe(STARTING_CHIPS);
    expect(w.audit()).toEqual({ ok: true, problems: [] });
  });
  it('after a Sit & Go ends, every table chip is back at its table issuer; a later cash-table seat is funded only by that table\'s own issuer', async () => {
    const { gs, store } = setup();
    const { all, room, tableId } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    seatAll(all);
    await playToFinish(room, all);
    const winner = all.find((c) => c.view.sng.me.place === 1)!;
    expect(gs.wallet.balance(seatId(tableId, room().session, winner.id))).toBe(0);
    winner.send({ t: 'createTable', name: 'Cash Game', settings: { ...DEFAULT_SETTINGS, startingStack: 5000 } });
    const cashId = winner.view.id;
    winner.send({ t: 'sit', seat: 0 });
    const cash = gs.rooms.get(cashId)!;
    expect(gs.wallet.balance(seatId(cashId, cash.session, winner.id))).toBe(5000);
    expect(gs.wallet.balance(roomIssuerId(cashId, cash.session))).toBe(-5000);
    expect(tableBooks(store, tableId).net).toBe(0);
    expect(bal(gs, winner)).toBe(STARTING_CHIPS);
    // no client message exists that carries chips from one table to another
    for (const t of ['cashOut', 'transfer', 'carryOver', 'moveChips', 'convert', 'sngToCash', 'withdrawRoomChips'])
      winner.send({ t, amount: 1, from: tableId, to: cashId }), expect(winner.lastError()).toBe('badRequest');
  }, 70000);
  it('there is no stats credit: personal stats carry no chip total, and the stats query never reads the ledger', async () => {
    const { gs, store } = setup();
    const { all, room } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    seatAll(all);
    await playToFinish(room, all);
    for (const c of all) {
      const st = personalStats(store, c.id);
      expect(Object.keys(st).sort()).toEqual(['bestHand', 'handsPlayed', 'handsWon', 'winRate']);
    }
    expect(read('server/stats.ts')).not.toMatch(/ledger_|FROM accounts|walletId/);
    expect((S as any).statsChipsWon).toBeUndefined();
  }, 70000);
});

describe('ledger nets to zero', () => {
  it('after entering, playing to a finish and a cancel, every currency nets to zero, the audit is clean, and each table closes with all chips back at its issuer', async () => {
    const { gs, store } = setup();
    const a = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    seatAll(a.all);
    await playToFinish(a.room, a.all);
    const b = sngLobby(gs, ['Dee22', 'Eve22', 'Fay22'].map((n) => n));
    b.all[0].send({ t: 'sit', seat: 0 });
    b.all[0].send({ t: 'endSession' });
    for (const tid of [a.tableId, b.tableId]) {
      const books = tableBooks(store, tid);
      expect(books.net, tid).toBe(0);
      expect(books.seatsHeld, tid).toBe(0);
      // self-contained: every ledger tx of this table is SESSION and only touches this table's accounts
      const foreign = store.all<any>(
        `SELECT DISTINCT e.account_id FROM ledger_entries e JOIN ledger_tx t ON t.id = e.tx_id WHERE t.ref LIKE ? AND e.account_id NOT LIKE ? AND e.account_id NOT LIKE ?`,
        `${tid}%`, `seat:${tid}:%`, `issuer:room:${tid}:%`);
      expect(foreign).toEqual([]);
      expect(store.all<any>("SELECT 1 FROM ledger_tx WHERE ref LIKE ? AND currency <> 'SESSION'", `${tid}%`)).toEqual([]);
    }
    for (const r of store.all<any>('SELECT currency, SUM(balance) AS s FROM accounts GROUP BY currency')) expect(Number(r.s), r.currency).toBe(0);
    expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
  }, 70000);
});

describe('Paul hardening kept: the finish result must be sound (fail closed)', () => {
  it('a finish entry for a player who is not an entrant is refused: nothing is saved, no table chip is reset, no ledger row is written', async () => {
    const { gs, store } = setup();
    const { all, room, tableId } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    const r = room();
    const outsider = new Client(gs, '10.0.9.99').signup('Outsider9');
    const stateBefore = sngRow(store, tableId);
    const txBefore = store.get<any>('SELECT COUNT(*) AS n FROM ledger_tx').n;
    const dailyBefore = dailySnap(store);
    const held = tableBooks(store, tableId).seatsHeld;
    r.sng = {
      ...structuredClone(r.sng),
      status: 'finished',
      finish: [
        { playerId: outsider.id, name: 'Outsider9', place: 1 },
        { playerId: all[1].id, name: 'Ann22', place: 2 },
        { playerId: all[2].id, name: 'Ben22', place: 3 },
      ],
    };
    expect(() => gs.sngSettle(r)).toThrow(/badPlaces/);
    expect(sngRow(store, tableId)).toEqual(stateBefore);
    expect(store.get<any>('SELECT COUNT(*) AS n FROM ledger_tx').n).toBe(txBefore);
    expect(tableBooks(store, tableId).seatsHeld).toBe(held);
    expect(dailySnap(store)).toEqual(dailyBefore);
    expect(bal(gs, outsider)).toBe(STARTING_CHIPS);
    // the same result with only entrants passes, resets the table chips, and moves no daily chip
    r.sng.finish[0] = { playerId: all[0].id, name: 'Hosty', place: 1 };
    gs.sngSettle(r);
    expect(tableBooks(store, tableId).seatsHeld).toBe(0);
    expect(dailySnap(store)).toEqual(dailyBefore);
    gs.sngSettle(r); // a repeat is harmless: nothing left to move
    expect(dailySnap(store)).toEqual(dailyBefore);
    expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
  });
  it('a finish with duplicate places, a missing finisher or a wrong count is refused', async () => {
    const { gs } = setup();
    const { all, room } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    const r = room();
    const base = structuredClone(r.sng);
    const mk = (finish: any[]) => ((r.sng = { ...structuredClone(base), status: 'finished', finish }), r);
    const f = (i: number, place: number) => ({ playerId: all[i].id, name: 'x', place });
    expect(() => gs.sngSettle(mk([f(0, 1), f(1, 1), f(2, 3)]))).toThrow(/badPlaces/);
    expect(() => gs.sngSettle(mk([f(0, 1), f(1, 2)]))).toThrow(/notFinished/);
    expect(() => gs.sngSettle(mk([f(0, 1), f(0, 2), f(2, 3)]))).toThrow(/badPlaces/);
    expect(() => gs.sngSettle(mk([f(0, 1), f(1, 2), f(2, 4)]))).toThrow(/badPlaces/);
  });
});

describe('strings come only from shared/strings.ts', () => {
  it('every S.sng.* key the Sit & Go screen uses exists, and the screen has no quoted sentence of its own', () => {
    const src = read('client/src/ui/SitGo.tsx');
    const used = [...new Set([...src.matchAll(/S\.sng\.(\w+)/g)].map((m) => m[1]))];
    expect(used.length).toBeGreaterThan(15);
    for (const k of used) expect((S.sng as any)[k], k).toBeDefined();
    expect(src.match(/['"`][A-Z][a-z]+ [a-z]+ [a-z]+[^'"`]*['"`]/g) ?? []).toEqual([]);
    expect(src).not.toMatch(/\bprize|\bentry\b|escrow|refund/i);
  });
  it('the server never sends sentences about the Sit & Go (view and notices carry codes and numbers only)', () => {
    expect(read('server/view.ts')).not.toMatch(/prize|escrow|refund|daily chips/i);
  });
});
