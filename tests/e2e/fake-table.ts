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
export function fakeTable(n: number, bet: number, bar: boolean, settled = false) {
  const seats = Array.from({ length: n }, (_, i) => seat(i, bet, bar));
  seats[0].cards = ['As', 'Kd'];
  // The pot pill shows the COLLECTED pot (potTotal minus the bets still in front of the players, see chipslide.tsx). Put the
  // widest pot in front of the bets: collected = the all-in total of the earlier rounds, potTotal = collected + the bets on the table.
  const collected = bar ? bet * (n - 1) + 100 : bet * n;
  const potTotal = collected + seats.reduce((a, x) => a + x.committed, 0);
  // settled = the betting round has just ended: every bet is gone from the table, the pot (potTotal) is the same
  if (settled) for (const x of seats) x.committed = 0;
  return {
    id: 'ABCDEFGHIJKLMNOP', name: 'Wide Pot', currency: 'SESSION', hostId: 'p0', isHost: false, locked: false,
    settings: { smallBlind: 50, bigBlind: 100, startingStack: 50000, maxSeats: n, turnSeconds: 600 },
    pending: [], running: true, handNo: 1, seats, seatedCount: n, button: n - 1, sb: n - 1, bb: 0, nextCommit: 'c'.repeat(64),
    hand: {
      no: 1, street: settled ? 'flop' : 'preflop', live: true, board: settled ? ['2c', '7d', 'Th'] : [], pot: potTotal, potTotal, currentBet: bet, toAct: bar ? 0 : null, turnMsLeft: 0, turnMs: 600000,
      runout: false, pendingRunout: false, commit: 'c'.repeat(64), seedsMixed: 0, odds: null,
    },
    result: null, lastFair: null,
    me: { seat: 0, seated: true, legal: bar ? { canCheck: false, canCall: true, callAmount: bet - 100, canRaise: true, minRaiseTo: bet * 2, maxRaiseTo: bet * 2 } : null, busted: false, sittingOut: false },
    hostPanel: null, watchers: 0, sng: null,
  };
}

