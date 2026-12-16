// Table views for the card animation tests and the demo recording (mocked socket). Built on fake-table.ts (same shape as
// server/view.ts). Not a test file. One hand at 6 (or n) seats: everyone is dealt in, then only the hero (seat 0) and the
// opponent at seat 3 (seat 1 heads-up) go on to a showdown that the opponent wins (resultTable 'opp').
import { fakeTable, resultTable } from './fake-table.ts';

export const BOARD = ['2c', '7d', 'Th', 'Js', 'Qs'];
const HERO = ['3c', '4d'];

function street(board: string[]) {
  return board.length === 0 ? 'preflop' : board.length === 3 ? 'flop' : board.length === 4 ? 'turn' : 'river';
}

/** A live hand: `board` cards out; before the flop everyone is in, from the flop on only seats 0 and the showdown opponent.
 *  bar = the hero is to act (action bar showing). */
export function handView(n: number, handNo: number, board: string[], opts: { bar?: boolean; button?: number } = {}) {
  const v = fakeTable(n, 0, !!opts.bar, false) as any;
  const opp = n <= 3 ? 1 : 3;
  v.handNo = handNo;
  v.hand.no = handNo;
  v.button = opts.button ?? (n === 2 ? 0 : opp);
  v.sb = v.button;
  v.bb = (v.button + 1) % n;
  v.seats.forEach((s: any) => {
    s.allIn = false;
    s.lastAction = null;
    s.stack = 4800 + s.seat * 150;
    s.committed = s.seat === 0 && opts.bar ? 100 : 0;
    s.isTurn = s.seat === 0 && !!opts.bar;
    if (board.length && s.seat !== 0 && s.seat !== opp) {
      s.folded = true;
      s.inHand = false;
      s.hasCards = false;
    }
  });
  v.seats[0].cards = HERO.slice();
  v.hand.board = board.slice();
  v.hand.street = street(board);
  v.hand.returned = {};
  v.hand.returnedStreet = null;
  v.hand.pot = 600;
  v.hand.potTotal = opts.bar ? 700 : 600;
  v.hand.currentBet = opts.bar ? 200 : 0;
  if (opts.bar) v.me.legal = { canCheck: false, canCall: true, callAmount: 100, canRaise: true, minRaiseTo: 400, maxRaiseTo: 4900 };
  return v;
}

/** The same hand at showdown: the opponent's faces arrive (server sends them only now) and the opponent wins. */
export function showdownView(n: number, handNo: number) {
  const v = resultTable(n, 'opp') as any;
  v.handNo = handNo;
  v.hand.no = handNo;
  v.seats.forEach((s: any) => (s.stack = 4800 + s.seat * 150));
  return v;
}

/** The showdown opponent of a view (seat 3, seat 1 at 3 seats or fewer) moved to another seat: its hole cards, hand, win and the
 *  button go with it, so the same hand can be shown with the revealed cards on a left or a right seat. */
export function showdownSeat(n: number) { return n <= 3 ? 1 : 3; }
export function moveShowdown(v: any, n: number, to: number) {
  const from = showdownSeat(n);
  if (from === to) return v;
  const A = v.seats[from], B = v.seats[to];
  for (const k of ['cards', 'hasCards', 'folded', 'inHand', 'bestCards', 'bestKey', 'won', 'allIn']) { const t = A[k]; A[k] = B[k]; B[k] = t; }
  if (v.button === from) v.button = to; else if (v.button === to) v.button = from;
  if (v.sb === from) v.sb = to;
  if (v.result) v.result.pots.forEach((p: any) => (p.winners = p.winners.map((w: number) => (w === from ? to : w === to ? from : w))));
  return v;
}

/** A connected table between hands: players seated, no hand dealt, no board, no hole cards (hand: null as view.ts sends it). */
export function emptyView(n: number) {
  const v = fakeTable(n, 0, false, false) as any;
  v.handNo = 1;
  v.running = true;
  v.hand = null;
  v.result = null;
  v.button = -1;
  v.sb = -1;
  v.bb = -1;
  v.me.legal = null;
  v.seats.forEach((s: any) => {
    s.allIn = false; s.lastAction = null; s.committed = 0; s.isTurn = false; s.inHand = false; s.hasCards = false; s.cards = null;
    s.folded = false; s.won = 0; s.bestKey = null; s.bestCards = null; s.stack = 4800 + s.seat * 150;
  });
  return v;
}
