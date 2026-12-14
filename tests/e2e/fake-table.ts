// Shared fake table view for the mocked-WebSocket layout tests (pot-bets.spec.ts, chipslide.spec.ts). Same shape as server/view.ts.
// Not a test file: no test() here, so specs can import it.

// The 8 free adult characters (shared/catalog.ts), as the server gives them to real players (game.ts signup cycles through them).
// The old id 'ava_ace' is not in the art manifest, so every mocked-socket shot showed empty avatar circles.
const FIXTURE_AVATARS = ['char_maya', 'char_kenji', 'char_arthur', 'char_priya', 'char_diego', 'char_elena', 'char_marcus', 'char_hana'];
function seat(i: number, bet: number, bar: boolean) {
  const hero = i === 0;
  const committed = hero && bar ? 100 : bet;
  return {
    seat: i, playerId: `p${i}`, name: hero ? 'Ace' : `Player${i + 1}`, stack: 0, connected: true, sittingOut: false, away: false, leaving: false,
    inHand: true, folded: false, allIn: true, committed, lastAction: 'allIn', cards: null as string[] | null, hasCards: true, isTurn: hero && bar, won: 0,
    bestKey: null, bestCards: null, avatar: FIXTURE_AVATARS[i % FIXTURE_AVATARS.length], frame: 'frame_none', odds: null,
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

/** A finished hand (result showing), for the neon win flash tests. Same shape as the server's view after a hand ends.
 *  kind: 'hero' = the hero wins a showdown with a straight (opponent shown, loses with a pair)
 *        'opp'  = the opponent at seat 3 (or seat 1 heads-up) wins and the hero loses
 *        'split'= the board plays for both the hero and that opponent: split pot, two winners
 *        'fold' = every opponent folded, the hero wins: no cards are shown, no best cards. */
export function resultTable(n: number, kind: 'hero' | 'opp' | 'split' | 'fold', button?: number) {
  const v = fakeTable(n, 0, false, false) as any;
  const opp = n <= 3 ? 1 : 3;
  const pot = 2400;
  v.seats.forEach((s: any, i: number) => {
    s.committed = 0;
    s.lastAction = null;
    s.isTurn = false;
    s.allIn = i === 0;
    const shown = kind !== 'fold' && (i === 0 || i === opp);
    if (i !== 0 && !shown) {
      s.folded = true;
      s.inHand = false;
      s.hasCards = false;
      s.cards = null;
    }
  });
  const hero = v.seats[0], o = v.seats[opp];
  let board = ['2c', '7d', 'Th', 'Js', 'Qs'];
  let winners = [0];
  if (kind === 'hero') {
    hero.cards = ['As', 'Kd']; hero.bestKey = 'straight'; hero.bestCards = ['As', 'Kd', 'Qs', 'Js', 'Th'];
    o.cards = ['9c', '9d']; o.bestKey = 'pair'; o.bestCards = ['9c', '9d', 'Qs', 'Js', 'Th'];
  } else if (kind === 'opp') {
    winners = [opp];
    hero.cards = ['3c', '4d']; hero.bestKey = 'highCard'; hero.bestCards = ['Qs', 'Js', 'Th', '7d', '4d'];
    o.cards = ['Ah', 'Kh']; o.bestKey = 'straight'; o.bestCards = ['Ah', 'Kh', 'Qs', 'Js', 'Th'];
  } else if (kind === 'split') {
    // board 4c 5d 6h 9s Kd: not a straight by itself, so the two winners (hero and opp) are the only ones with a straight (each holds 7 + 8);
    // the old board Ah Kd Qs Jc Ts was a broadway straight that played for every seat, so all nine shown hands tied, and the extra
    // hands of the crowded showdown repeated board cards (Paul r1 on pack 0532, non-blocking 6)
    board = ['4c', '5d', '6h', '9s', 'Kd'];
    winners = [0, opp];
    hero.cards = ['7s', '8s']; hero.bestKey = 'straight'; hero.bestCards = ['4c', '5d', '6h', '7s', '8s'];
    o.cards = ['7h', '8d']; o.bestKey = 'straight'; o.bestCards = ['4c', '5d', '6h', '7h', '8d'];
  } else {
    board = ['2c', '7d', 'Th'];
    hero.cards = ['As', 'Kd'];
  }
  for (const w of winners) v.seats[w].won = kind === 'split' ? pot / 2 : pot;
  // the dealer button sits on a seat whose cards are shown (hero heads-up, the shown opponent at 6 seats). A button on a FOLDED seat
  // (no hole cards drawn) overlaps its neighbour's avatar / the board in this layout even without the flash: see the report.
  v.button = button ?? (n === 2 ? 0 : opp); // `button`: put it on a chosen seat (e.g. a folded one, no hole cards drawn)
  v.sb = v.button;
  v.bb = (v.button + 1) % n;
  v.hand.street = 'complete';
  v.hand.live = false;
  v.hand.board = board;
  v.hand.pot = 0;
  v.hand.potTotal = pot;
  v.hand.toAct = null;
  v.hand.returned = {};
  v.hand.returnedStreet = null;
  v.me.legal = null;
  const shares: Record<number, number> = {};
  for (const w of winners) shares[w] = kind === 'split' ? pot / 2 : pot;
  v.result = {
    byFold: kind === 'fold',
    pots: [{ amount: pot, winners, shares, handKey: kind === 'fold' ? null : kind === 'opp' ? 'straight' : kind === 'split' ? 'straight' : 'straight', uncalled: false }],
  };
  return v;
}

/** A finished showdown with every seat's cards face up, the hero and one opponent splitting a wide pot. */
export function showdownAll(n: number) {
  const v = resultTable(n, 'split') as any;
  // extra shown hands (losers): no card is used twice in the fixture (board 4c 5d 6h 9s Kd, hero 7s 8s, opp 7h 8d), and none makes a
  // straight or a better hand (no pair with the board, no flush: at most two of a suit with the board)
  const hands = [['2c', '2h'], ['3c', '3h'], ['8c', '8h'], ['Tc', 'Th'], ['Jc', 'Jh'], ['Qc', 'Qh'], ['Ac', 'Ah'], ['3s', '2s'], ['2d', '3d']];
  v.seats.forEach((s: any, i: number) => {
    if (s.won > 0) s.won = 88888;
    if (i !== 0 && !s.cards) { s.folded = false; s.inHand = true; s.hasCards = true; s.cards = hands[i % hands.length]; }
  });
  v.hand.potTotal = 177776;
  // the result banner shows the server's award per winner: keep the result in step with the wide pot (it used to stay at the 2,400 of resultTable,
  // so the banner said "wins 1,200" while the pot was 177,776 and each winner had +88,888)
  v.result.pots = [{ ...v.result.pots[0], amount: 177776, shares: Object.fromEntries(v.result.pots[0].winners.map((w: number) => [w, 88888])) }];
  return v;
}
