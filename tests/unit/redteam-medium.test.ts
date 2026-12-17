// Red-team 2026-12-14, the two Medium findings.
// 1. The seed reveal exposed folded cards: the seed is no longer sent; only cards that were shown are opened.
// 2. Name spoofing: names are checked server-side against reserved names and other members' names at the same tables,
//    after folding lookalike characters, case and spacing.
import { describe, it, expect, afterEach } from 'vitest';
import { Store } from '../../server/db.ts';
import { GameServer } from '../../server/game.ts';
import { DEFAULT_SETTINGS } from '../../server/engine/settings.ts';
import { verifyShownCards } from '../../shared/fairness.ts';
import { nameKey, isReservedName, cleanName } from '../../server/validate.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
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
  constructor(public gs: GameServer, public ip = '10.0.0.1') { this.conn = gs.connect(ip, (m) => this.inbox.push(JSON.parse(JSON.stringify(m))), () => {}); }
  send(o: any) { this.gs.receive(this.conn, JSON.stringify(o)); }
  last(t: string) { return [...this.inbox].reverse().find((m) => m.t === t); }
  lastError() { return this.last('error')?.code; }
  get view() { return this.last('table')?.table; }
  signup(name: string) { this.send({ t: 'signup', name }); this.id = this.last('me')?.me?.id ?? ''; return this; }
}
async function until(fn: () => boolean, ms = 3000) {
  const end = performance.now() + ms;
  while (!fn()) { if (performance.now() > end) throw new Error('timeout waiting'); await sleep(5); }
}
function tableWith(gs: GameServer, names: string[]) {
  const host = new Client(gs).signup(names[0]);
  host.send({ t: 'createTable', name: 'Test Table', settings: { ...DEFAULT_SETTINGS, turnSeconds: 10 } });
  const tableId = host.view.id;
  const invite = host.view.hostPanel.invite;
  const others = names.slice(1).map((n, i) => {
    const c = new Client(gs, '10.0.1.' + (i + 2)).signup(n);
    c.send({ t: 'useInvite', token: invite.token });
    host.send({ t: 'approve', playerId: c.id, ok: true });
    c.send({ t: 'openTable', id: tableId });
    return c;
  });
  const all = [host, ...others];
  all.forEach((c, i) => c.send({ t: 'sit', seat: i }));
  return { host, others, all, tableId };
}

describe('Medium 1: the reveal exposes only cards that were shown', () => {
  it('fold hand: no seed anywhere; a spectator gets no openings of folded hole cards; own cards are opened', async () => {
    const gs = setup();
    const { host, all, tableId } = tableWith(gs, ['Alice', 'Bob', 'Cleo']);
    const spec = new Client(gs, '10.0.2.9').signup('Spec');
    spec.send({ t: 'useInvite', token: host.view.hostPanel.invite.token });
    host.send({ t: 'approve', playerId: spec.id, ok: true });
    spec.send({ t: 'openTable', id: tableId });
    host.send({ t: 'run', on: true });
    await until(() => !!all[0].view?.hand?.live);
    for (let k = 0; k < 6 && all[0].view.hand?.live; k++) {
      const v = all[0].view;
      const c = all.find((x) => x.view.hand?.toAct === x.view.me.seat);
      if (!c) break;
      c.send({ t: 'act', action: 'fold', hand: v.hand.no });
      await sleep(20);
    }
    await until(() => !!all[0].view.lastFair);
    const rec = gs.store.hands(tableId)[0] as any;
    for (const c of [...all, spec]) {
      const f = c.view.lastFair;
      expect(f.serverSeed).toBeUndefined();
      expect(f.clientSeeds).toBeUndefined();
      expect(JSON.stringify(f)).not.toContain(rec.fairness.serverSeed);
      expect(f.positionCommits).toHaveLength(52);
      const v = await verifyShownCards(globalThis.crypto.subtle, f);
      expect(v).toMatchObject({ ok: true, problems: [] });
    }
    const sf = spec.view.lastFair;
    const n = sf.dealOrder.length;
    expect(Object.keys(sf.holes)).toEqual([]);
    expect(sf.openings.filter((o: any) => o.pos < 2 * n)).toEqual([]);
    const pf = all[1].view.lastFair;
    expect(pf.openings.filter((o: any) => o.pos < 2 * n)).toHaveLength(2);
    spec.send({ t: 'history' });
    const h = spec.last('historyText');
    expect(h.text).not.toContain('Revealed seed');
    expect(h.text).not.toContain(rec.fairness.serverSeed);
  });
});

describe('Medium 2: name spoofing', () => {
  it('folds lookalikes, case and spacing', () => {
    expect(nameKey('Alice')).toBe(nameKey('\u0410lice'));
    expect(nameKey('Alice')).toBe(nameKey('ALICE'));
    expect(nameKey('Alice')).toBe(nameKey('A l i c e'));
    expect(nameKey('Alice')).toBe(nameKey('\uff21lice'));
    expect(nameKey('Bob')).toBe(nameKey('B0b'));
    expect(nameKey('Alice')).not.toBe(nameKey('Alicia'));
  });
  it('reserved names and control characters are refused', () => {
    for (const n of ['Host', 'SYSTEM', 'Dealer', '\u0410dmin', 'Support']) expect(isReservedName(n)).toBe(true);
    expect(isReservedName('Alice')).toBe(false);
    expect(cleanName('Ali\u0000ce')).toBeNull();
    expect(cleanName('Ali\u202ece')).toBeNull();
  });
  it('cannot rename to another table member, including lookalike / case / spacing variants; own rename still works', () => {
    const gs = setup();
    const { all } = tableWith(gs, ['Alice', 'Bob']);
    const bob = all[1];
    for (const n of ['Alice', 'alice', ' ALICE ', '\u0410lice', 'A.lice', 'H0st', 'Host']) bob.send({ t: 'rename', name: n });
    expect(gs.store.player(bob.id)!.name).toBe('Bob');
    bob.send({ t: 'rename', name: 'Bobby' });
    expect(gs.store.player(bob.id)!.name).toBe('Bobby');
    bob.send({ t: 'rename', name: 'ali\u0441e' });
    expect(gs.store.player(bob.id)!.name).toBe('Bobby');
  });
  it('signup refuses reserved names', () => {
    const gs = setup();
    const c = new Client(gs).signup('System');
    expect(c.lastError()).toBe('reservedName');
  });
});
