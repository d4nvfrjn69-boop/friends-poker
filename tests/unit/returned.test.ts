import { describe, it, expect } from 'vitest';
import { Hand } from '../../server/engine/hand.ts';
import { freshDeck } from '../../server/engine/cards.ts';
import { stackDeck } from './helpers.ts';

const mk = (stacks: number[], button: number, deck = freshDeck(), sb = 50, bb = 100) =>
  new Hand({ players: stacks.map((stack, seat) => ({ seat, stack })), button, smallBlind: sb, bigBlind: bb, deck });

describe('hand.returned: uncalled chips of the betting round that just ended', () => {
  it('fold-win with an uncalled raise: the excess over the caller-to-be comes back to the raiser', () => {
    // heads-up, button = seat 0 = small blind. SB raises to 1000, BB folds.
    const h = mk([5000, 5000], 0);
    h.act(0, 'raise', 1000);
    h.act(1, 'fold');
    expect(h.isComplete).toBe(true);
    expect(h.result!.byFold).toBe(true);
    expect(h.returned).toEqual({ 0: 900 }); // 1000 - BB 100
    // credited: the winner got the whole pot (1100); the part that was really won is 200, the 900 is his own money back
    expect(h.result!.won[0]).toBe(1100);
    expect(h.result!.won[0]! - h.returned[0]).toBe(200);
  });
  it('showdown with an uncalled all-in excess: equals the uncalled pot of the result', () => {
    const deck = stackDeck(['Kc Kd', 'Qc Qd', 'Ac Ad', '2c 7d'], '3h 8s 9d Jc 4s');
    const h = mk([1000, 300, 600, 100], 0, deck, 5, 10);
    h.act(3, 'raise', 100);
    h.act(0, 'raise', 1000);
    h.act(1, 'call');
    h.act(2, 'call');
    h.finishRunout();
    expect(h.isComplete).toBe(true);
    const unc = h.result!.pots.filter((p) => p.uncalled);
    expect(unc.length).toBe(1);
    expect(h.returned).toEqual({ [unc[0].winners[0]]: unc[0].amount });
    expect(h.returned[0]).toBe(400);
  });
  it('street end where all bets are called: returned = 0', () => {
    const h = mk([5000, 5000, 5000], 0);
    h.act(0, 'call'); // button calls BB
    h.act(1, 'call'); // SB completes
    h.act(2, 'check'); // BB option
    expect(h.street).toBe('flop');
    expect(h.returned).toEqual({});
  });
  it('street end with an uncalled all-in excess that is followed by a runout: the excess is reported', () => {
    const h = mk([1000, 300], 0);
    h.act(0, 'raise', 1000); // SB all-in
    h.act(1, 'call'); // BB all-in for 300
    expect(h.pendingRunout).toBe(true);
    expect(h.returned).toEqual({ 0: 700 });
  });
});

// Through the real server: the view field must equal what the ledger credited for that hand.
import { Store } from '../../server/db.ts';
import { GameServer } from '../../server/game.ts';
import { DEFAULT_SETTINGS } from '../../server/engine/settings.ts';
import { seatId } from '../../server/wallet.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => boolean, ms = 4000) {
  const end = performance.now() + ms;
  while (!fn()) {
    if (performance.now() > end) throw new Error('timeout waiting');
    await sleep(5);
  }
}
class Client {
  inbox: any[] = [];
  conn: any;
  id = '';
  constructor(public gs: GameServer) {
    this.conn = gs.connect('10.0.0.1', (m) => this.inbox.push(JSON.parse(JSON.stringify(m))), () => {});
  }
  send(o: any) { this.gs.receive(this.conn, JSON.stringify(o)); }
  last(t: string) { for (let i = this.inbox.length - 1; i >= 0; i--) if (this.inbox[i].t === t) return this.inbox[i]; return undefined; }
  get view() { return this.last('table')?.table; }
  signup(name: string) { this.send({ t: 'signup', name }); this.id = this.last('me').me.id; return this; }
}

describe('view hand.returned through the server and the ledger', () => {
  it('fold-win with an uncalled raise: the view carries the returned amount and the ledger settles the hand', async () => {
    const store = new Store(':memory:');
    const gs = new GameServer(store, { resultMs: 5000, startMs: 10, runoutMs: 10, graceMs: 80 });
    try {
      const host = new Client(gs).signup('Hosty');
      host.send({ t: 'createTable', name: 'Test Table', settings: { ...DEFAULT_SETTINGS, turnSeconds: 60 } });
      const tableId = host.view.id;
      const invite = host.view.hostPanel.invite;
      const ann = new Client(gs).signup('Ann22');
      ann.send({ t: 'useInvite', token: invite.token });
      host.send({ t: 'approve', playerId: ann.id, ok: true });
      ann.send({ t: 'openTable', id: tableId });
      host.send({ t: 'sit', seat: 0 });
      ann.send({ t: 'sit', seat: 1 });
      host.send({ t: 'run', on: true });
      await until(() => host.view?.hand?.live);
      const all = [host, ann];
      const v = () => host.view;
      // preflop: the player to act raises to 1000, the other folds
      const first = all[v().hand.toAct];
      const raiserSeat = v().hand.toAct;
      first.send({ t: 'act', action: 'raise', amount: 1000, hand: v().hand.no });
      await until(() => v().hand.toAct !== raiserSeat);
      const folder = all[v().hand.toAct];
      folder.send({ t: 'act', action: 'fold', hand: v().hand.no });
      await until(() => !!v().result);
      const bb = v().settings.bigBlind;
      expect(v().hand.returned).toEqual({ [raiserSeat]: 1000 - bb });
      // ledger: one 'hand' transaction for this hand; the raiser's seat account is credited with the net of the hand
      const rows = store.all<any>(`SELECT e.account_id AS a, e.delta AS d FROM ledger_entries e JOIN ledger_tx t ON t.id = e.tx_id WHERE t.kind = 'hand' AND t.ref = ?`, `${tableId}#${v().hand.no}`);
      const raiser = all[raiserSeat];
      const delta = rows.find((r) => r.a === seatId(tableId, gs.rooms.get(tableId)!.session, raiser.id))?.d;
      // The ledger settles the hand as ONE net entry per seat: raiser put in 1000 and got the pot 1000 + bb, net +bb.
      // There is no separate ledger line for the uncalled return, so the check is: ledger net = pot credited - chips put in
      // = (bb + 1000) - 1000, i.e. the pot the raiser really won once his own returned 1000 - bb is taken out.
      expect(delta).toBe(bb);
      expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
    } finally {
      gs.shutdown();
    }
  });
});
