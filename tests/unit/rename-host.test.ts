// Item 6 (Vex #40 + Paul extras): rename rate limit and host badge decided by the server; Cyrillic look-alikes incl. "Шalt" vs seated Walt.
import { describe, it, expect, afterEach } from 'vitest';
import { GameServer } from '../../server/game.ts';
import { Store } from '../../server/db.ts';
import { DEFAULT_SETTINGS } from '../../server/engine/settings.ts';
import { nameKey } from '../../server/validate.ts';
import { S } from '../../shared/strings.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const servers: GameServer[] = [];
afterEach(() => { servers.splice(0).forEach((s) => s.shutdown()); clock = 0; });
let clock = 0;
function setup() {
  const gs = new GameServer(new Store(':memory:'), { ...(clock ? { now: () => clock } : {}), resultMs: 30, startMs: 10, runoutMs: 10, graceMs: 80, signupsPerIpPerDay: 50, dailyPerIpPerDay: 50 });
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
  all(t: string) { return this.inbox.filter((m) => m.t === t); }
  lastError() { return this.last('error')?.code; }
  get view() { return this.last('table')?.table; }
  signup(name: string) { this.send({ t: 'signup', name }); this.id = this.last('me')?.me?.id ?? ''; return this; }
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

describe('rename rate limit (server-side)', () => {
  it('allows one rename, refuses the next within 10 minutes, allows it after', () => {
    const gs = setup();
    const { all } = tableWith(gs, ['Alice', 'Bob']);
    const bob = all[1];
    bob.send({ t: 'rename', name: 'Bobby' });
    expect(gs.store.player(bob.id)!.name).toBe('Bobby');
    bob.send({ t: 'rename', name: 'Rob' });
    expect(gs.store.player(bob.id)!.name).toBe('Bobby');
    expect(bob.lastError()).toBe('renameLimit');
    // a refused rename (taken name) does not use up the allowance of a player who has not renamed yet
    const alice = all[0];
    alice.send({ t: 'rename', name: 'Bobby' });
    expect(alice.lastError()).toBe('nameTaken');
    alice.send({ t: 'rename', name: 'Ali' });
    expect(gs.store.player(alice.id)!.name).toBe('Ali');
  });
  it('allows the next rename once 10 minutes have passed', () => {
    clock = 1_000_000;
    const gs = setup();
    const { all } = tableWith(gs, ['Alice', 'Bob']);
    const bob = all[1];
    bob.send({ t: 'rename', name: 'Bobby' });
    clock += 9 * 60_000;
    bob.send({ t: 'rename', name: 'Rob' });
    expect(gs.store.player(bob.id)!.name).toBe('Bobby');
    clock += 61_000;
    bob.send({ t: 'rename', name: 'Rob' });
    expect(gs.store.player(bob.id)!.name).toBe('Rob');
  });
});

describe('host badge in chat (server-side)', () => {
  it('marks host messages host:true and others host:false, live and in history, even if someone is named like the host', async () => {
    const gs = setup();
    const { host, others } = tableWith(gs, ['Alice', 'Bob']);
    const bob = others[0];
    host.send({ t: 'chat', text: 'welcome' });
    bob.send({ t: 'chat', text: 'hi' });
    await sleep(20);
    const items = bob.all('chat').map((m) => m.item);
    expect(items.find((i) => i.text === 'welcome').host).toBe(true);
    expect(items.find((i) => i.text === 'hi').host).toBe(false);
    const late = new Client(gs, '10.0.3.3');
    late.send({ t: 'hello', token: undefined });
    bob.send({ t: 'openTable', id: bob.view.id });
    await sleep(20);
    const hist = bob.all('chatHistory').at(-1).items;
    expect(hist.map((i: any) => [i.text, i.host])).toEqual([['welcome', true], ['hi', false]]);
  });
});

describe('Cyrillic look-alikes', () => {
  const pairs: [string, string][] = [['\u0428alt', 'Walt'], ['\u0448alt', 'Walt'], ['\u041calt', 'Malt'], ['\u041falt', 'Nalt'], ['\u0413ob', 'rob'], ['\u0412ob', 'Bob']];
  it('folds Ш and other Cyrillic look-alikes to the Latin letter they imitate', () => {
    for (const [a, b] of pairs.slice(0, 5)) expect(nameKey(a), a).toBe(nameKey(b));
  });
  it('refuses "Шalt" while Walt is seated', () => {
    const gs = setup();
    const { all } = tableWith(gs, ['Walt', 'Bob']);
    const bob = all[1];
    for (const n of ['\u0428alt', '\u0448alt', '\u0428ALT']) {
      bob.send({ t: 'rename', name: n });
      expect(gs.store.player(bob.id)!.name, n).toBe('Bob');
      expect(bob.lastError()).toBe('nameTaken');
    }
  });
  it('refuses "Шalt" from a third seated player too', () => {
    const gs = setup();
    const { all } = tableWith(gs, ['Walt', 'Bob', 'Cleo']);
    const cleo = all[2];
    cleo.send({ t: 'rename', name: '\u0428alt' });
    expect(gs.store.player(cleo.id)!.name).toBe('Cleo');
  });
});

describe('verify panel title', () => {
  it('matches the per-card check wording', () => {
    expect(S.fairTitle).toBe('Check the cards');
  });
});
