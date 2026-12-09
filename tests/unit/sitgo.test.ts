// Sit & Go rule tests. Names start with the SITGO-SPEC.md rule id. Written before the code.
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Store } from '../../server/db.ts';
import { GameServer } from '../../server/game.ts';
import { walletId, issuerId, STARTING_CHIPS } from '../../server/wallet.ts';
import { ECONOMY } from '../../server/economy.ts';
import { parseClientMsg } from '../../server/validate.ts';
import { personalStats } from '../../server/stats.ts';
import { assignPlaces } from '../../server/sitgo.ts';
import { ENTRY_OPTIONS, SNG_STACK, SNG_LEVELS, SNG_LEVEL_MS_DEFAULT, payoutShares, prizeAmounts } from '../../shared/sitgo.ts';
import { S } from '../../shared/strings.ts';
import { verifyHand } from '../../shared/fairness.ts';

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

describe('SNG-F6 fixed payout table', () => {
  it('shares: 2-3 players winner takes all; 4-5 players 65/35; 6 players 50/30/20', () => {
    expect(payoutShares(2)).toEqual([100]);
    expect(payoutShares(3)).toEqual([100]);
    expect(payoutShares(4)).toEqual([65, 35]);
    expect(payoutShares(5)).toEqual([65, 35]);
    expect(payoutShares(6)).toEqual([50, 30, 20]);
    expect(() => payoutShares(1)).toThrow();
    expect(() => payoutShares(7)).toThrow();
  });
  it('amounts always add up to the pool exactly (no rake, no leftovers), remainder to 1st', () => {
    for (const entry of ENTRY_OPTIONS)
      for (let n = 2; n <= 6; n++) {
        const a = prizeAmounts(n, entry);
        expect(a.reduce((x, y) => x + y, 0)).toBe(n * entry);
        expect(a.length).toBe(payoutShares(n).length);
        expect([...a].sort((x, y) => y - x)).toEqual(a);
      }
    expect(prizeAmounts(6, 1000)).toEqual([3000, 1800, 1200]);
    expect(prizeAmounts(5, 250)).toEqual([813, 437]); // 812.5 and 437.5 round down, the remainder goes to 1st
  });
  it('fixed constants: entry options, 3,000 stack, 10 levels, default level length 4 minutes', () => {
    expect([...ENTRY_OPTIONS]).toEqual([250, 500, 1000, 2000]);
    expect(SNG_STACK).toBe(3000);
    expect(SNG_LEVELS.length).toBe(10);
    expect(SNG_LEVELS[0]).toEqual({ sb: 25, bb: 50 });
    for (let i = 1; i < SNG_LEVELS.length; i++) expect(SNG_LEVELS[i].bb).toBeGreaterThan(SNG_LEVELS[i - 1].bb);
    expect(SNG_LEVEL_MS_DEFAULT).toBe(240000);
  });
});

describe('SNG-F4 elimination order', () => {
  it('places count down from the players left; bigger stack at hand start finishes higher; tie -> lower seat', () => {
    expect(assignPlaces(4, [{ playerId: 'a', start: 500, seat: 2 }, { playerId: 'b', start: 900, seat: 1 }])).toEqual([
      { playerId: 'b', place: 3 },
      { playerId: 'a', place: 4 },
    ]);
    expect(assignPlaces(3, [{ playerId: 'x', start: 700, seat: 4 }, { playerId: 'y', start: 700, seat: 1 }])).toEqual([
      { playerId: 'y', place: 2 },
      { playerId: 'x', place: 3 },
    ]);
    expect(assignPlaces(5, [{ playerId: 'z', start: 100, seat: 0 }])).toEqual([{ playerId: 'z', place: 5 }]);
  });
});

describe('SNG-F1 private; SNG-F2 starts when full; SNG-E1 entry', () => {
  it('SNG-F1: host-created, invite-only, never listed', () => {
    const { gs } = setup();
    const { host, all, tableId } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    for (const t of ['listSitGos', 'sitgos', 'publicSitGos', 'browseSitGo', 'lobbySitGo']) expect(parseClientMsg(JSON.stringify({ t }))).toBeNull();
    const stranger = new Client(gs, '10.7.7.7').signup('Strngr');
    expect(stranger.last('me').me.tables).toEqual([]);
    stranger.send({ t: 'openTable', id: tableId });
    expect(stranger.lastError()).toBe('notMember');
    stranger.send({ t: 'sit', seat: 0 });
    expect(stranger.lastError()).toMatch(/noTable|notMember/);
    expect(host.last('me').me.tables.find((x: any) => x.id === tableId)).toMatchObject({ host: true, sng: true });
    expect(all[1].view.sng.status).toBe('registering');
  });
  it('SNG-E1: entry is one balanced PLAY ledger tx wallet -> escrow; the wallet only drops by the entry', () => {
    const { gs, store } = setup();
    const { host, all, tableId } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22'], { entry: 500 });
    const before = bal(gs, all[1]);
    all[1].send({ t: 'sit', seat: 1 });
    expect(all[1].lastError()).toBeUndefined();
    expect(bal(gs, all[1])).toBe(before - 500);
    expect(gs.wallet.balance(`escrow:sng:${tableId}`)).toBe(500);
    const l = gs.wallet.ledgerFor(walletId(all[1].id)).find((x) => x.kind === 'sngEntry')!;
    expect(l).toMatchObject({ delta: -500, currency: 'PLAY' });
    const rows = store.all<any>(`SELECT a.id, a.currency, e.delta, e.currency AS ec FROM ledger_entries e JOIN ledger_tx t ON t.id = e.tx_id JOIN accounts a ON a.id = e.account_id WHERE t.kind = 'sngEntry'`);
    expect(rows.length).toBe(2);
    expect(rows.every((r) => r.currency === 'PLAY' && r.ec === 'PLAY')).toBe(true);
    expect(rows.reduce((s, r) => s + r.delta, 0)).toBe(0);
    expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
    void host;
  });
  it('SNG-E1: a short wallet is refused with no change; bad entries, seat counts and extra fields are refused', () => {
    const { gs } = setup();
    const { all, tableId } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22'], { entry: 2000 });
    gs.wallet.ensureAccount(issuerId('daily'), 'system', 'issuer', 'PLAY', true);
    gs.wallet.transfer('test', 'drain', 'test', null, walletId(all[1].id), issuerId('daily'), STARTING_CHIPS - 100);
    all[1].send({ t: 'sit', seat: 1 });
    expect(all[1].lastError()).toBe('notEnoughChips');
    expect(bal(gs, all[1])).toBe(100);
    expect(gs.wallet.balance(`escrow:sng:${tableId}`)).toBe(0);
    expect(all[1].view.me.seated).toBe(false);
    const h = all[0];
    for (const bad of [{ entry: 300 }, { entry: 0 }, { entry: -500 }, { entry: 500.5 }, { seats: 1 }, { seats: 7 }, { seats: 3.5 }, { levelMs: 1000 }, { prizes: [100] }, { stack: 999999 }, { entry: '500' }]) {
      h.inbox = [];
      h.send({ t: 'createSitGo', name: 'x y z', seats: 3, entry: 500, ...bad });
      expect(h.lastError()).toBe('badRequest');
    }
  });
  it('SNG-F2: starts exactly when the last seat fills; not before; nobody can start or pause it', async () => {
    const { gs } = setup();
    const { all, room } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    all[0].send({ t: 'sit', seat: 0 });
    all[1].send({ t: 'sit', seat: 1 });
    await sleep(120);
    expect(room().sng.status).toBe('registering');
    expect(room().running).toBe(false);
    expect(all[0].view.hand).toBeNull();
    all[0].send({ t: 'run', on: true });
    expect(all[0].lastError()).toBe('sngFixed');
    await sleep(60);
    expect(all[0].view.hand).toBeNull();
    all[2].send({ t: 'sit', seat: 2 });
    await until(() => all[0].view?.hand?.live);
    expect(room().sng.status).toBe('running');
    all[0].send({ t: 'run', on: false });
    expect(all[0].lastError()).toBe('sngFixed');
    expect(room().running).toBe(true);
    for (const c of all) expect(c.view.seats.filter(Boolean).every((s: any) => s.stack > 0)).toBe(true);
  });
});

describe('SNG-E2 stack; SNG-X1/X2 fairness; SNG-X4 reconnect', () => {
  it('SNG-E2: equal SESSION stack from the tournament issuer; PLAY and SESSION never mix', () => {
    const { gs, store } = setup();
    const { all, room } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    seatAll(all);
    for (const c of all) {
      const a = gs.wallet.account(`seat:${room().id}:${room().session}:${c.id}`)!;
      expect(a).toMatchObject({ currency: 'SESSION', balance: SNG_STACK });
      expect(bal(gs, c)).toBe(STARTING_CHIPS - 500);
    }
    expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
    expect(store.all<any>('SELECT currency, SUM(balance) AS s FROM accounts GROUP BY currency').every((r) => Number(r.s) === 0)).toBe(true);
    expect(gs.wallet.account(`escrow:sng:${room().id}`)!.currency).toBe('PLAY');
  });
  it('SNG-X1: same commit-reveal as cash tables: commit before the hand, seed revealed after, verifyHand ok', async () => {
    const { gs } = setup();
    const { all } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    const commit0 = all[0].view.nextCommit;
    expect(commit0).toMatch(/^[0-9a-f]{64}$/);
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    expect(all[0].view.hand.commit).toBe(commit0);
    expect(all[0].view.lastFair).toBeNull();
    const v = all[0].view;
    all[v.hand.toAct].send({ t: 'act', action: 'fold', hand: v.hand.no });
    const other = all.find((c) => c.view.hand?.toAct === c.view.me.seat);
    if (other) other.send({ t: 'act', action: 'fold', hand: other.view.hand.no });
    await until(() => !!all[0].view.lastFair);
    const res = await verifyHand(globalThis.crypto.subtle, all[0].view.lastFair);
    expect(res).toMatchObject({ ok: true, problems: [] });
    expect(read('server/game.ts')).toMatch(/deckFor\(seed, room\.id, handNo, clientSeeds\)/);
  });
  it('SNG-X2: no deck anywhere in a view; other players\' hole cards stay hidden during the hand', async () => {
    const { gs } = setup();
    const { all, room } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    for (const c of all) {
      const json = JSON.stringify(c.view);
      expect(json).not.toMatch(/"deck"/i);
      for (const s of c.view.seats.filter(Boolean)) if (s.playerId !== c.id) expect(s.cards).toBeNull();
      expect(JSON.stringify(c.view.sng)).not.toMatch(/deck|hole|seed/i);
    }
    void room;
  });
  it('SNG-X4: a reconnecting device (new socket, hello + openTable) gets a fresh full table copy with the Sit & Go state', async () => {
    const { gs } = setup();
    const { all, tableId } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    const re = new Client(gs, '10.0.9.2');
    re.send({ t: 'hello', token: all[1].token });
    re.send({ t: 'openTable', id: tableId });
    expect(re.view.sng).toMatchObject({ status: 'running', level: 1, left: 3, entry: 500 });
    expect(re.view.me.seated).toBe(true);
    expect(re.view.hand.live).toBe(true);
    expect(re.view.seats.find((s: any) => s?.playerId === re.last('me').me.id).cards).toHaveLength(2);
  });
});

describe('SNG-F3 blinds on a server timer', () => {
  it('SNG-F3: levels rise on the server clock, apply from the next hand, the last level repeats, clients cannot change settings', async () => {
    const { gs } = setup({ sngLevelMs: 90 });
    const { all, room } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    const v0 = all[0].view.sng;
    expect(v0).toMatchObject({ level: 1, sb: 25, bb: 50, left: 3 });
    expect(v0.nextInMs).toBeGreaterThan(0);
    expect(v0.nextInMs).toBeLessThanOrEqual(90);
    expect(v0.next).toEqual({ sb: 50, bb: 100 });
    await until(() => (all[0].view?.sng?.level ?? 0) >= 2, 2000);
    expect(all[0].view.sng.sb).toBe(50);
    all[0].send({ t: 'settings', settings: { smallBlind: 1, bigBlind: 2, startingStack: 9999, maxSeats: 6, turnSeconds: 10 } });
    expect(all[0].lastError()).toBe('sngFixed');
    for (let i = 0; i < 20; i++) gs.sngLevelUp(room());
    expect(room().sng.level).toBe(SNG_LEVELS.length - 1);
    expect(all[0].view.sng.next).toBeNull();
    expect(all[0].view.sng.nextInMs).toBeNull();
    gs.sngLevelUp(room());
    expect(room().sng.level).toBe(SNG_LEVELS.length - 1);
  });
  it('SNG-U2: level length is server config only, default 4 minutes, absent from every client message', () => {
    expect(read('server/main.ts')).toMatch(/POKER_SNG_LEVEL_MS/);
    expect(read('server/main.ts')).toMatch(/sngLevelMs/);
    expect(read('server/game.ts')).toMatch(/sngLevelMs \?\? SNG_LEVEL_MS_DEFAULT/);
    expect(parseClientMsg(JSON.stringify({ t: 'createSitGo', name: 'Abc def', seats: 3, entry: 500, levelMs: 1000 }))).toBeNull();
    for (const f of files('client/src')) expect(read(f)).not.toMatch(/levelMs|LEVEL_MS/);
    expect(read('shared/sitgo.ts')).toMatch(/SNG_LEVEL_MS_DEFAULT = 240_?000/);
  });
});

describe('full tournaments: SNG-F5, SNG-F7, SNG-E3..E7', () => {
  it('3 players to a finish: places recorded, winner paid the pool, escrow 0, session chips reset, no more hands, ledger clean', async () => {
    const { gs, store } = setup();
    const { all, room, tableId } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22'], { entry: 500 });
    seatAll(all);
    await playToFinish(room, all);
    const sng = room().sng;
    expect(sng.finish.map((f: any) => f.place).sort()).toEqual([1, 2, 3]);
    const winner = all.find((c) => c.id === sng.finish.find((f: any) => f.place === 1).playerId)!;
    expect(bal(gs, winner)).toBe(STARTING_CHIPS - 500 + 1500);
    for (const c of all.filter((x) => x !== winner)) expect(bal(gs, c)).toBe(STARTING_CHIPS - 500);
    expect(gs.wallet.balance(`escrow:sng:${tableId}`)).toBe(0);
    expect(all.reduce((s, c) => s + bal(gs, c), 0)).toBe(3 * STARTING_CHIPS);
    expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
    // session chips reset: every seat account of this room is empty
    for (const r of store.all<any>("SELECT balance FROM accounts WHERE kind = 'seat' AND id LIKE ?", `seat:${tableId}:%`)) expect(r.balance).toBe(0);
    // persisted finishing order equals the in-memory one
    expect(JSON.parse(store.get<any>('SELECT state FROM sitgo WHERE table_id = ?', tableId).state).finish.map((f: any) => f.place)).toEqual(sng.finish.map((f: any) => f.place));
    // no more hands once finished
    const hn = all[0].view.handNo;
    await sleep(200);
    expect(all[0].view.handNo).toBe(hn);
    expect(room().running).toBe(false);
    // everybody sees the same final standings; each player sees their own place
    for (const c of all) {
      const v = c.view.sng;
      expect(v.status).toBe('finished');
      expect(v.finish.map((f: any) => f.place)).toEqual([1, 2, 3]);
      expect(v.me.place).toBe(sng.finish.find((f: any) => f.playerId === c.id).place);
    }
    expect(winner.view.sng.me.prize).toBe(1500);
    // stats: prize chips count as "chips won"; entry is not subtracted
    expect(personalStats(store, winner.id).chipsWon).toBe(1500);
  }, 70000);
  it('SNG-E3 / SNG-E5 / SNG-E7: 4 players, top 2 paid from the escrow only; no tx touches two players; payout cannot repeat; no cosmetics', async () => {
    const { gs, store } = setup();
    const { all, room, tableId } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22', 'Cal22'], { entry: 250 });
    seatAll(all);
    const itemsBefore = all.map((c) => store.ownedItems(c.id).join());
    await playToFinish(room, all);
    const fin = room().sng.finish;
    const first = all.find((c) => c.id === fin.find((f: any) => f.place === 1).playerId)!;
    const second = all.find((c) => c.id === fin.find((f: any) => f.place === 2).playerId)!;
    expect(bal(gs, first)).toBe(STARTING_CHIPS - 250 + 650);
    expect(bal(gs, second)).toBe(STARTING_CHIPS - 250 + 350);
    const losers = all.filter((c) => c !== first && c !== second);
    for (const c of losers) expect(bal(gs, c)).toBe(STARTING_CHIPS - 250);
    expect(gs.wallet.balance(`escrow:sng:${tableId}`)).toBe(0);
    // SNG-E5: nothing ever moves between two players' accounts outside a hand settlement
    for (const r of walletOwnersPerTx(store)) {
      const kind = store.get<any>('SELECT kind FROM ledger_tx WHERE id = ?', r.tx_id).kind;
      if (kind !== 'hand') expect(r.n, `tx ${r.tx_id} (${kind}) touches several players`).toBeLessThanOrEqual(1);
    }
    const kinds = store.all<any>("SELECT kind, COUNT(*) AS n FROM ledger_tx WHERE kind LIKE 'sng%' GROUP BY kind").map((x) => x.kind).sort();
    expect(kinds).toEqual(['sngEntry', 'sngPrize']);
    // paid once: a second payout is refused and changes nothing
    const total = all.reduce((s, c) => s + bal(gs, c), 0);
    expect(() => gs.sngPayout(room())).toThrow(/alreadyPaid|notFinished/);
    expect(all.reduce((s, c) => s + bal(gs, c), 0)).toBe(total);
    // SNG-E7: no item, badge, emote or frame came from the tournament
    expect(all.map((c) => store.ownedItems(c.id).join())).toEqual(itemsBefore);
    expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
  }, 70000);
  it('SNG-E4 / CAP-2: a prize past the 100,000 cap is clipped, the clipped part is logged and goes to the sink, never to a player', async () => {
    const { gs, store } = setup();
    const { all, room } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22'], { entry: 500 });
    for (const c of all) gs.wallet.transfer('grant', 'test top-up', 'test', null, issuerId('grant'), walletId(c.id), ECONOMY.maxChipBalance - 100 - STARTING_CHIPS);
    for (const c of all) expect(bal(gs, c)).toBe(ECONOMY.maxChipBalance - 100);
    seatAll(all);
    await playToFinish(room, all);
    const first = all.find((c) => c.id === room().sng.finish.find((f: any) => f.place === 1).playerId)!;
    expect(bal(gs, first)).toBe(ECONOMY.maxChipBalance);
    const prize = gs.wallet.ledgerFor(walletId(first.id)).find((x) => x.kind === 'sngPrize')!;
    expect(prize.delta).toBe(600); // wallet had 99,400 after the entry: room for 600 of the 1,500
    expect(prize.reason).toMatch(/clipped 900/);
    expect(gs.wallet.balance(issuerId('sngclip'))).toBe(900); // the clipped chips sit in a system sink account
    for (const c of all) expect(bal(gs, c)).toBeLessThanOrEqual(ECONOMY.maxChipBalance);
    expect(gs.wallet.balance(`escrow:sng:${room().id}`)).toBe(0);
    expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
    expect(store.all<any>("SELECT 1 FROM ledger_tx WHERE kind = 'sngClip'").length).toBe(1);
  }, 70000);
  it('SNG-E5: forged client messages cannot start, finish, pay or repeat a payout; one active Sit & Go per player', () => {
    const { gs } = setup();
    for (const t of ['sngPayout', 'payout', 'prize', 'sngFinish', 'sngStart', 'sngLevel', 'sngLevelUp', 'claimPrize', 'setBalance', 'sngPlace'])
      expect(parseClientMsg(JSON.stringify({ t, amount: 5, place: 1, id: 'x' }))).toBeNull();
    const a = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    seatAll(a.all);
    const host2 = a.all[0];
    host2.send({ t: 'createSitGo', name: 'Second Go', seats: 2, entry: 250 });
    const second = host2.view.id;
    expect(second).not.toBe(a.tableId);
    host2.send({ t: 'sit', seat: 0 });
    expect(host2.lastError()).toBe('sngBusy');
    const before = bal(gs, host2);
    host2.send({ t: 'sit', seat: 1 });
    expect(bal(gs, host2)).toBe(before);
  });
  it('SNG-E5: production code never mints through payPrize; prizes come only from the escrow', () => {
    for (const f of files('server')) if (f !== 'server/wallet.ts') expect(read(f), f).not.toMatch(/\.payPrize\(/);
    expect(read('server/wallet.ts')).toMatch(/payFromEscrow/);
    expect(read('server/game.ts')).not.toMatch(/grantItem|shop\.grant(?!Starters)/);
    expect(read('server/sitgo.ts')).not.toMatch(/grantItem|equip/);
  });
  it('SNG-F7: no re-entry: rebuy, late sit and stand are refused; a busted player sees "You finished Nth"', async () => {
    const { gs } = setup();
    const { all, room } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22', 'Cal22']);
    const late = new Client(gs, '10.0.9.99').signup('Late22');
    all[0].send({ t: 'newInvite' });
    late.send({ t: 'useInvite', token: all[0].view.hostPanel.invite.token });
    all[0].send({ t: 'approve', playerId: late.id, ok: true });
    late.send({ t: 'openTable', id: room().id });
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    all[1].send({ t: 'rebuy' });
    expect(all[1].lastError()).toBe('sngNoRebuy');
    all[1].send({ t: 'stand' });
    expect(all[1].lastError()).toBe('sngNoLeave');
    late.send({ t: 'sit', seat: 3 });
    expect(late.lastError()).toBe('sngStarted');
    all[0].send({ t: 'sitOut', out: true });
    expect(all[0].lastError()).toBe('sngFixed');
    all[0].send({ t: 'kick', playerId: all[1].id });
    expect(all[0].lastError()).toBe('sngFixed');
    all[0].send({ t: 'endSession' });
    expect(all[0].lastError()).toBe('sngFixed');
    expect(late.view.me.seated).toBe(false);
    await playToFinish(room, all);
    const loser = all.find((c) => c.view.sng.me.place === 4)!;
    const word = S.sng.youFinished(4);
    expect(word).toBe('You finished 4th');
    expect(loser).toBeTruthy();
    expect(S.sng.youFinished(1)).toBe('You finished 1st');
    expect(S.sng.youFinished(2)).toBe('You finished 2nd');
    expect(S.sng.youFinished(3)).toBe('You finished 3rd');
    expect(S.sng.youFinished(11)).toBe('You finished 11th');
    // after the finish nobody can sit, rebuy or leave a mark on the ledger
    loser.send({ t: 'rebuy' });
    expect(loser.lastError()).toMatch(/sngNoRebuy|notSeated/);
  }, 70000);
});

describe('SNG-E6 refunds', () => {
  it('standing up before the start returns the entry in full', () => {
    const { gs } = setup();
    const { all, tableId, room } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    const before = bal(gs, all[1]);
    all[1].send({ t: 'sit', seat: 1 });
    all[1].send({ t: 'stand' });
    expect(bal(gs, all[1])).toBe(before);
    expect(gs.wallet.balance(`escrow:sng:${tableId}`)).toBe(0);
    expect(all[1].view.me.seated).toBe(false);
    expect(room().sng.status).toBe('registering');
    expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
    // and the same player can sit again
    all[1].send({ t: 'sit', seat: 2 });
    expect(bal(gs, all[1])).toBe(before - 500);
  });
  it('the host cancelling before the start returns every entry', () => {
    const { gs } = setup();
    const { all, tableId, room } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    all[0].send({ t: 'sit', seat: 0 });
    all[1].send({ t: 'sit', seat: 1 });
    all[0].send({ t: 'endSession' });
    for (const c of all) expect(bal(gs, c)).toBe(STARTING_CHIPS);
    expect(gs.wallet.balance(`escrow:sng:${tableId}`)).toBe(0);
    expect(room().sng.status).toBe('cancelled');
    expect(all[2].view.sng.status).toBe('cancelled');
    all[2].send({ t: 'sit', seat: 2 });
    expect(all[2].lastError()).toBe('sngStarted');
  });
  it('a server restart before the finish returns every entry; nothing reaches the daily balance twice', async () => {
    const store = new Store(':memory:');
    const a = setup({}, store);
    const { all, tableId } = sngLobby(a.gs, ['Hosty', 'Ann22', 'Ben22']);
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    const ids = all.map((c) => c.id);
    a.gs.shutdown();
    const b = setup({}, store);
    for (const id of ids) expect(b.gs.wallet.balance(walletId(id))).toBe(STARTING_CHIPS);
    expect(b.gs.wallet.balance(`escrow:sng:${tableId}`)).toBe(0);
    expect(b.gs.wallet.audit()).toEqual({ ok: true, problems: [] });
    const again = setup({}, store); // a second restart must not refund again
    for (const id of ids) expect(again.gs.wallet.balance(walletId(id))).toBe(STARTING_CHIPS);
    const c0 = new Client(again.gs, '10.0.9.1');
    c0.send({ t: 'hello', token: all[0].token });
    c0.send({ t: 'openTable', id: tableId });
    expect(c0.view.sng.status).toBe('cancelled');
  });
});

describe('SNG-X3 disconnected players', () => {
  it('a disconnected player times out and folds, stays dealt in (never auto sit-out) and the level clock keeps running', async () => {
    const { gs } = setup({ sngLevelMs: 120 });
    const { all, room } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    const away = all[2];
    const awaySeat = 2;
    gs.disconnect(away.conn);
    let timeouts = 0;
    const end = Date.now() + 15000;
    while (Date.now() < end && timeouts < 3 && room().sng.status === 'running') {
      const v = all[0].view;
      for (const c of [all[0], all[1]]) {
        const cv = c.view;
        const L = cv?.me?.legal;
        if (L && cv.hand?.toAct === cv.me.seat) c.send({ t: 'act', action: L.canCall ? 'call' : 'check', hand: cv.handNo });
      }
      if (v?.hand?.live && v.hand.toAct === awaySeat && gs.expireTurn(room(), true)) timeouts++;
      await sleep(5);
    }
    expect(timeouts).toBeGreaterThanOrEqual(2);
    const seatObj = room().table.seats[awaySeat];
    if (seatObj) expect(seatObj.sittingOut).toBe(false); // still dealt in
    await until(() => (all[0].view?.sng?.level ?? 0) >= 2, 2000); // blinds kept running
    expect(room().sng.status === 'running' || room().sng.status === 'finished').toBe(true);
  }, 30000);
});

describe('SNG-W1 wording', () => {
  const flat = (o: any, p = ''): [string, string][] =>
    typeof o === 'string' ? [[p, o]] : typeof o === 'function' ? [[p, String(o(1234, 5678, 'X', 3, 2))]] : o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => flat(v, p ? p + '.' + k : k)) : [];
  it('all Sit & Go strings: play chips, "Entry: N chips", no $, buy, rebuy, jackpot, big win, VIP, rank, profit, winnings, cash, slot words', () => {
    const strs = flat(S.sng, 'sng');
    expect(strs.length).toBeGreaterThan(25);
    for (const [k, v] of strs) expect(`${k}: ${v}`).not.toMatch(/\$|\bbuy|rebuy|re-buy|jackpot|big win|\bvip\b|\brank|profit|winnings|\bcash|slot|donat|money|real/i);
    expect(S.sng.entryLine(500)).toBe('Entry: 500 chips');
    expect(S.sng.prizeLine(1500)).toMatch(/1,500 chips/);
    for (const code of ['sngFixed', 'sngNoRebuy', 'sngNoLeave', 'sngStarted', 'sngBusy']) expect((S.errors as any)[code], code).toBeTruthy();
    for (const f of ['client/src/ui/SitGo.tsx']) {
      const src = read(f);
      expect(src).not.toMatch(/jackpot|big win|\bvip\b|rebuy|"\$|>\s*\$|\$\s*\{?[^}]*\}?\s*chips/i);
      expect(src).toMatch(/S\.sng\./);
    }
  });
  it('SNG-W1: new user-facing text lives in shared/strings.ts only (no quoted sentences in SitGo.tsx)', () => {
    const src = read('client/src/ui/SitGo.tsx');
    expect(src.match(/>\s*[A-Z][a-z]+ [a-z]+[^<{]*</g) ?? []).toEqual([]);
  });
});
