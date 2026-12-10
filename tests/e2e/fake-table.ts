// Shared fake table view for the mocked-WebSocket layout tests (pot-bets.spec.ts, chipslide.spec.ts). Same shape as server/view.ts.
// Not a test file: no test() here, so specs can import it.

function seat(i: number, bet: number, bar: boolean) {
  const hero = i === 0;
  const committed = hero && bar ? 100 : bet;
  return {
    seat: i, playerId: `p${i}`, name: hero ? 'Ace' : `Player${i + 1}`, stack: 0, connected: true, sittingOut: false, away: false, leaving: false,
    inHand: true, folded: false, allIn: true, committed, lastAction: 'allIn', cards: null as string[] | null, hasCards: true, isTurn: hero && bar, won: 0,
    bestKey: null, bestCards: null, avatar: 'ava_ace', frame: 'frame_none', odds: null,
  };
}
export function fakeTable(n: number, bet: number, bar: boolean, settled: false | 'street' | 'over' = false) {
  const seats = Array.from({ length: n }, (_, i) => seat(i, bet, bar));
  seats[0].cards = ['As', 'Kd'];
  // The pot pill shows the pot INCLUDING the bets still in front of the players (as Paul passed it): potTotal = sum of all bets.
  const potTotal = bar ? bet * (n - 1) + 100 : bet * n;
  // settled = 'street': the betting round ended and the hand went on to the flop (every bet swept into the pot, same hand).
  //           'over':   the hand ended (fold-win) with the bets still in front of the players.
  if (settled) for (const x of seats) x.committed = 0;
  const over = settled === 'over';
  return {
    id: 'ABCDEFGHIJKLMNOP', name: 'Wide Pot', currency: 'SESSION', hostId: 'p0', isHost: false, locked: false,
    settings: { smallBlind: 50, bigBlind: 100, startingStack: 50000, maxSeats: n, turnSeconds: 600 },
    pending: [], running: true, handNo: 1, seats, seatedCount: n, button: n - 1, sb: n - 1, bb: 0, nextCommit: 'c'.repeat(64),
    hand: {
      no: 1, street: over ? 'complete' : settled ? 'flop' : 'preflop', live: !over, board: settled ? ['2c', '7d', 'Th'] : [], pot: potTotal, potTotal, currentBet: bet, toAct: bar ? 0 : null, turnMsLeft: 0, turnMs: 600000,
      returned: {}, returnedStreet: settled ? 'preflop' : null,
      runout: false, pendingRunout: false, commit: 'c'.repeat(64), seedsMixed: 0, odds: null,
    },
    result: over ? { byFold: true, pots: [{ amount: potTotal, winners: [0], handKey: null, uncalled: false }] } : null, lastFair: null,
    me: { seat: 0, seated: true, legal: bar ? { canCheck: false, canCall: true, callAmount: bet - 100, canRaise: true, minRaiseTo: bet * 2, maxRaiseTo: bet * 2 } : null, busted: false, sittingOut: false },
    hostPanel: null, watchers: 0, sng: null,
  };
}


/** A custom view: `committed` = this round's bet of each seat (index = seat), `folded` = seats that folded.
 *  settled as in fakeTable. The pot is the sum of the bets (the pill shows the pot including live bets). */
export function customTable(committed: number[], folded: number[], settled: false | 'street' | 'over' = false, returned: Record<number, number> | null = {}, returnedStreet: string | null = 'preflop') {
  const v = fakeTable(committed.length, 0, false, false) as any;
  v.seats.forEach((s: any, i: number) => {
    s.committed = committed[i];
    s.folded = folded.includes(i);
    s.inHand = !folded.includes(i);
    s.allIn = false;
    s.lastAction = null;
  });
  const pot = committed.reduce((a, b) => a + b, 0);
  v.hand.pot = pot;
  v.hand.potTotal = pot;
  v.me.legal = null;
  // the server's field: seat -> uncalled chips returned in the round that just ended (null = an old server that does not send it)
  if (returned === null) delete v.hand.returned;
  else v.hand.returned = returned;
  v.hand.returnedStreet = returnedStreet; // the street of the round the field belongs to (the street the bets were on)
  if (settled) {
    for (const s of v.seats) s.committed = 0;
    if (settled === 'street') {
      v.hand.street = 'flop';
      v.hand.board = ['2c', '7d', 'Th'];
    } else {
      v.hand.street = 'complete';
      v.hand.live = false;
      v.result = { byFold: true, pots: [{ amount: pot, winners: [0], handKey: null, uncalled: false }] };
    }
  }
  return v;
}
