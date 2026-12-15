// Item 7 lows (red-team 2026-12-14): socket caps per IP and per player, per-player action rate limit, sliding session-token expiry.
import { describe, it, expect, afterEach } from 'vitest';
import { GameServer, MAX_SOCKETS_PER_IP, MAX_SOCKETS_PER_PLAYER, TOKEN_IDLE_MS } from '../../server/game.ts';
import { Store } from '../../server/db.ts';

let clock = 1_000_000;
const servers: GameServer[] = [];
afterEach(() => { servers.splice(0).forEach((s) => s.shutdown()); clock = 1_000_000; });
function setup() {
  const gs = new GameServer(new Store(':memory:'), { now: () => clock, resultMs: 30, startMs: 10, runoutMs: 10, graceMs: 80, signupsPerIpPerDay: 500, dailyPerIpPerDay: 500 });
  servers.push(gs);
  return gs;
}
class Client {
  inbox: any[] = [];
  conn: any;
  closed = false;
  id = '';
  token = '';
  constructor(public gs: GameServer, public ip = '10.0.0.1') {
    this.conn = gs.connect(ip, (m) => this.inbox.push(JSON.parse(JSON.stringify(m))), () => (this.closed = true));
  }
  send(o: any) { this.gs.receive(this.conn, JSON.stringify(o)); }
  last(t: string) { return [...this.inbox].reverse().find((m) => m.t === t); }
  errors() { return this.inbox.filter((m) => m.t === 'error').map((m) => m.code); }
  signup(name: string) { this.send({ t: 'signup', name }); this.id = this.last('me')?.me?.id ?? ''; this.token = this.last('session')?.token ?? ''; return this; }
}

describe('socket caps', () => {
  it(`accepts ${MAX_SOCKETS_PER_IP} sockets from one IP and refuses the next`, () => {
    const gs = setup();
    const cs = Array.from({ length: MAX_SOCKETS_PER_IP }, () => new Client(gs, '10.9.9.9'));
    expect(cs.some((c) => c.closed)).toBe(false);
    const extra = new Client(gs, '10.9.9.9');
    expect(extra.closed).toBe(true);
    const other = new Client(gs, '10.9.9.10');
    expect(other.closed).toBe(false);
  });
  it(`allows ${MAX_SOCKETS_PER_PLAYER} sockets per player and refuses the next sign-in`, () => {
    const gs = setup();
    const a = new Client(gs, '10.1.0.1').signup('Ann');
    const token = a.token;
    const more: Client[] = [];
    for (let i = 1; i < MAX_SOCKETS_PER_PLAYER; i++) {
      const c = new Client(gs, '10.1.0.' + (i + 1));
      c.send({ t: 'hello', token });
      more.push(c);
    }
    expect(more.every((c) => c.last('me'))).toBe(true);
    const extra = new Client(gs, '10.1.0.99');
    extra.send({ t: 'hello', token });
    expect(extra.errors()).toContain('tooManySockets');
    expect(extra.closed).toBe(true);
    expect(extra.last('me')).toBeUndefined();
  });
});

describe('per-player action rate limit', () => {
  it('limits a player across sockets even when each socket stays under its own limit', () => {
    const gs = setup();
    const a = new Client(gs, '10.2.0.1').signup('Ann');
    const b = new Client(gs, '10.2.0.2');
    b.send({ t: 'hello', token: a.token });
    let slow = 0;
    for (let i = 0; i < 20; i++) for (const c of [a, b]) { c.send({ t: 'stats' }); }
    for (const c of [a, b]) slow += c.errors().filter((e) => e === 'slowDown').length;
    expect(slow).toBeGreaterThan(0);
  });
});

describe('session token expiry', () => {
  it('a token unused for 30 days is refused; use within 30 days keeps it alive', () => {
    const gs = setup();
    const a = new Client(gs, '10.3.0.1').signup('Ann');
    clock += TOKEN_IDLE_MS - 1000;
    const b = new Client(gs, '10.3.0.2');
    b.send({ t: 'hello', token: a.token });
    expect(b.last('me')).toBeTruthy();
    clock += TOKEN_IDLE_MS + 1000;
    const c = new Client(gs, '10.3.0.3');
    c.send({ t: 'hello', token: a.token });
    expect(c.errors()).toContain('sessionExpired');
    expect(c.last('me')).toBeUndefined();
  });
});
