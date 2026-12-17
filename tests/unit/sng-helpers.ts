// Shared helpers for the Sit & Go session-chip tests (same shape as the helpers in sitgo.test.ts).
import { Store } from '../../server/db.ts';
import { GameServer } from '../../server/game.ts';
import { walletId } from '../../server/wallet.ts';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const servers: GameServer[] = [];

export function setup(opts: any = {}, store = new Store(':memory:')) {
  const gs = new GameServer(store, { resultMs: 30, startMs: 10, runoutMs: 10, graceMs: 80, signupsPerIpPerDay: 50, dailyPerIpPerDay: 50, ...opts });
  servers.push(gs);
  return { gs, store };
}
export class Client {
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
export async function until(fn: () => boolean, ms = 4000) {
  // monotonic deadline: a box freeze steps Date.now() forward and expired wall-clock deadlines early (gate 50096074064 gate 2)
  const end = performance.now() + ms;
  while (!fn()) {
    if (performance.now() > end) throw new Error('timeout waiting');
    await sleep(5);
  }
}
export const bal = (gs: GameServer, c: Client) => gs.wallet.balance(walletId(c.id));

/** Host creates a Sit & Go; friends join by invite + approval. Nobody is seated yet. */
export function sngLobby(gs: GameServer, names: string[], o: { seats?: number } = {}) {
  const host = new Client(gs, '10.0.9.1').signup(names[0]);
  host.send({ t: 'createSitGo', name: 'Friday Go', seats: o.seats ?? names.length });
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
export function seatAll(all: Client[]) {
  all.forEach((c, i) => c.send({ t: 'sit', seat: i }));
}
/** Everyone shoves or calls: each hand ends with busts, so a Sit & Go finishes quickly. */
export async function playToFinish(room: () => any, all: Client[], ms = 60000) {
  const end = performance.now() + ms;
  while (room().sng.status !== 'finished') {
    if (performance.now() > end) throw new Error('Sit & Go did not finish: ' + JSON.stringify(room().sng.finish));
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
