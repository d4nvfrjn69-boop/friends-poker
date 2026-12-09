import { describe, it, expect } from 'vitest';
import { Hand } from '../../server/engine/hand.ts';
import { shuffledDeck, freshDeck, shuffle } from '../../server/engine/cards.ts';
import { stackDeck } from './helpers.ts';

const mk = (stacks: number[], button: number, deck = freshDeck(), sb = 5, bb = 10) =>
  new Hand({ players: stacks.map((stack, seat) => ({ seat, stack })), button, smallBlind: sb, bigBlind: bb, deck });

const total = (h: Hand) => h.players.reduce((s, p) => s + p.stack, 0);

describe('blinds and action order', () => {
  it('3+ players: SB left of button, BB next, UTG acts first preflop', () => {
    const h = mk([1000, 1000, 1000, 1000], 0);
    expect(h.sbSeat).toBe(1);
    expect(h.bbSeat).toBe(2);
    expect(h.toAct).toBe(3);
    expect(h.get(1)!.committed).toBe(5);
    expect(h.get(2)!.committed).toBe(10);
  });
  it('heads-up: button is the small blind and acts first preflop, last postflop', () => {
    const h = mk([1000, 1000], 1);
    expect(h.sbSeat).toBe(1);
    expect(h.bbSeat).toBe(0);
    expect(h.toAct).toBe(1);
    expect(h.act(1, 'call').ok).toBe(true);
    expect(h.toAct).toBe(0); // BB option
    expect(h.legal(0)!.canCheck).toBe(true);
    expect(h.legal(0)!.canRaise).toBe(true);
    h.act(0, 'check');
    expect(h.street).toBe('flop');
    expect(h.toAct).toBe(0); // non-button first after the flop
    h.act(0, 'check');
    expect(h.toAct).toBe(1);
  });
  it('big blind gets the option when limped to', () => {
    const h = mk([1000, 1000, 1000], 0);
    h.act(0, 'call'); // button (UTG in 3-handed)
    h.act(1, 'call');
    expect(h.toAct).toBe(2);
    expect(h.legal(2)!.canCheck).toBe(true);
    h.act(2, 'raise', 30);
    expect(h.toAct).toBe(0);
  });
  it('rejects out-of-turn and illegal actions (fail closed)', () => {
    const h = mk([1000, 1000, 1000], 0);
    expect(h.act(1, 'call')).toEqual({ ok: false, error: 'notYourTurn' });
    expect(h.act(0, 'check')).toEqual({ ok: false, error: 'cannotCheck' });
    expect(h.act(0, 'raise', 15)).toEqual({ ok: false, error: 'raiseTooSmall' });
    expect(h.act(0, 'raise', 5000)).toEqual({ ok: false, error: 'badAmount' });
    expect(h.act(0, 'raise', 20.5)).toEqual({ ok: false, error: 'badAmount' });
    expect(h.act(0, 'raise', NaN)).toEqual({ ok: false, error: 'badAmount' });
    expect(h.act(0, 'bogus' as any)).toEqual({ ok: false, error: 'badAction' });
    expect(h.toAct).toBe(0);
  });
});

describe('min-raise rules', () => {
  it('a raise must be at least the size of the last full raise', () => {
    const h = mk([1000, 1000, 1000, 1000], 0);
    expect(h.legal(3)!.minRaiseTo).toBe(20);
    h.act(3, 'raise', 50); // raise of 40
    expect(h.legal(0)!.minRaiseTo).toBe(90);
    expect(h.act(0, 'raise', 80).ok).toBe(false);
    expect(h.act(0, 'raise', 90).ok).toBe(true);
    expect(h.legal(1)!.minRaiseTo).toBe(130);
  });
  it('postflop minimum bet is the big blind', () => {
    const h = mk([1000, 1000], 0);
    h.act(0, 'call');
    h.act(1, 'check');
    expect(h.legal(1)!.minRaiseTo).toBe(10);
    expect(h.act(1, 'raise', 9).ok).toBe(false);
  });
  it('incomplete all-in raise does not reopen betting for players who already acted', () => {
    // seats: 0 button, 1 SB, 2 BB, 3 UTG
    const h = mk([1000, 1000, 1000, 130], 0);
    h.act(3, 'call'); // 10
    h.act(0, 'raise', 100); // full raise of 90
    h.act(1, 'fold');
    h.act(2, 'fold');
    // UTG had acted (called) but faces a full raise: may re-raise
    expect(h.legal(3)!.canRaise).toBe(true);
    h.act(3, 'raise', 130); // all-in, only +30 (< 90): incomplete
    expect(h.get(3)!.allIn).toBe(true);
    const L = h.legal(0)!;
    expect(L.canRaise).toBe(false); // button cannot re-raise
    expect(L.callAmount).toBe(30);
    expect(h.act(0, 'raise', 300).ok).toBe(false);
    h.act(0, 'call');
    expect(h.pendingRunout).toBe(true);
    expect(h.isComplete).toBe(false);
    h.finishRunout();
    expect(h.isComplete).toBe(true);
  });
  it('incomplete all-in: players who have not acted yet may still raise', () => {
    const h = mk([1000, 1000, 1000, 1000, 60], 0); // seat 4 short
    h.act(3, 'raise', 50); // UTG raise of 40
    h.act(4, 'raise', 60); // all-in +10 incomplete
    const L = h.legal(0)!;
    expect(L.canRaise).toBe(true);
    expect(L.minRaiseTo).toBe(100); // 60 + last full raise 40
  });
  it('short all-ins that add up to a full raise reopen the action', () => {
    const h = mk([1000, 1000, 1000, 1000, 35, 50], 0);
    // SB=1 BB=2 UTG=3
    h.act(3, 'raise', 30); // +20 full raise, min raise now 20
    h.act(4, 'raise', 35); // +5 incomplete
    h.act(5, 'raise', 50); // +15 incomplete, but 50-30 = 20 = full raise
    h.act(0, 'call');
    h.act(1, 'call');
    h.act(2, 'call');
    expect(h.toAct).toBe(3);
    expect(h.legal(3)!.canRaise).toBe(true);
  });
  it('cannot raise when everyone else is all-in', () => {
    const h = mk([1000, 50], 0); // HU: 0 is button/SB
    h.act(0, 'raise', 1000);
    expect(h.legal(1)!.canRaise).toBe(false);
    h.act(1, 'call');
    expect(h.toAct).toBeNull();
    expect(h.board.length).toBe(0);
    expect(h.stepRunout()).toBe(true);
    expect(h.board.length).toBe(3); // flop
    h.stepRunout();
    expect(h.board.length).toBe(4); // turn
    h.stepRunout();
    expect(h.board.length).toBe(5); // river
    expect(h.isComplete).toBe(false);
    h.stepRunout(); // showdown
    expect(h.isComplete).toBe(true);
    expect(h.stepRunout()).toBe(false);
    expect(h.runout).toBe(true);
    expect(h.board.length).toBe(5);
  });
});

describe('pots', () => {
  it.each([
    {
      name: 'three all-ins with different stacks',
      players: [
        { seat: 0, total: 100, folded: false },
        { seat: 1, total: 300, folded: false },
        { seat: 2, total: 500, folded: false },
        { seat: 3, total: 500, folded: false },
      ],
      want: [
        { amount: 400, eligible: [0, 1, 2, 3] },
        { amount: 600, eligible: [1, 2, 3] },
        { amount: 400, eligible: [2, 3] },
      ],
    },
    {
      name: 'folded player money stays in the pots',
      players: [
        { seat: 0, total: 200, folded: true },
        { seat: 1, total: 100, folded: false },
        { seat: 2, total: 400, folded: false },
      ],
      want: [
        { amount: 300, eligible: [1, 2] },
        { amount: 400, eligible: [2] },
      ],
    },
    {
      name: 'everyone equal is one pot',
      players: [
        { seat: 0, total: 50, folded: false },
        { seat: 4, total: 50, folded: false },
        { seat: 8, total: 50, folded: true },
      ],
      want: [{ amount: 150, eligible: [0, 4] }],
    },
  ])('$name', ({ players, want }) => {
    const pots = Hand.buildPots(players);
    expect(pots).toEqual(want);
    expect(pots.reduce((s, p) => s + p.amount, 0)).toBe(players.reduce((s, p) => s + p.total, 0));
  });

  it('side pots with 3 all-ins are awarded to the right players', () => {
    // button 0, SB 1, BB 2, UTG 3. Deal order: 1,2,3,0
    const deck = stackDeck(['Kc Kd', 'Qc Qd', 'Ac Ad', '2c 7d'], '3h 8s 9d Jc 4s');
    const h = mk([1000, 300, 600, 100], 0, deck);
    h.act(3, 'raise', 100); // UTG all-in (aces)
    h.act(0, 'raise', 1000); // button all-in (junk)
    h.act(1, 'call'); // SB all-in 300 (kings)
    h.act(2, 'call'); // BB all-in 600 (queens)
    h.finishRunout();
    expect(h.isComplete).toBe(true);
    const r = h.result!;
    expect(r.pots.map((p) => p.amount)).toEqual([400, 600, 600, 400]);
    expect(r.won[3]).toBe(400); // aces win main
    expect(r.won[1]).toBe(600); // kings win side 1
    expect(r.won[2]).toBe(600); // queens win side 2
    expect(r.won[0]).toBe(400); // uncalled chips go back to the button
    expect(r.pots[3].uncalled).toBe(true);
    expect(total(h)).toBe(2000);
  });

  it('split pot with odd chip goes to first winner left of the button', () => {
    // 3 players; board makes a straight for both callers; chips 5+10+10... make odd pot
    const deck = stackDeck(['2c 3d', '2d 3c', '7h 7s'], 'Th Js Qd Kc Ah');
    // button 0. deal order 1,2,0. seat 0 gets 7h7s, but board is a broadway straight -> all tie
    const h = mk([1000, 1000, 1000], 0, deck, 5, 10);
    h.act(0, 'fold');
    h.act(1, 'call');
    h.act(2, 'check');
    for (const s of ['flop', 'turn', 'river']) {
      expect(h.street).toBe(s);
      h.act(1, 'check');
      h.act(2, 'check');
    }
    // pot = 20, split 10/10, no odd chip. Do a second scenario with an odd pot below.
    expect(h.result!.won).toEqual({ 1: 10, 2: 10 });
  });

  it('odd chip rule with an odd pot', () => {
    // folded player contributes an odd chip: SB 5 folds after limp? Use blinds 5/10 and a 15 call.
    const deck = stackDeck(['2c 3d', '2d 3c', '7h 7s'], 'Th Js Qd Kc Ah');
    const h = mk([1000, 1000, 1000], 0, deck, 5, 10);
    h.act(0, 'call'); // button 10
    h.act(1, 'fold'); // SB folds 5 -> pot 25
    h.act(2, 'check');
    for (let i = 0; i < 3; i++) {
      h.act(2, 'check');
      h.act(0, 'check');
    }
    // winners 0 and 2 tie (board straight). Pot 25 -> 13 / 12. First left of button among winners is seat 2.
    expect(h.result!.won).toEqual({ 2: 13, 0: 12 });
    expect(h.result!.pots[0].winners).toEqual([2, 0]);
  });

  it('kicker decides at showdown and the board shows hole cards', () => {
    const deck = stackDeck(['As Kd', 'Ah Qd'], '2c 7h 9s Ac 4d');
    // HU button 1 -> deal order 0,1
    const h = mk([500, 500], 1, deck);
    h.act(1, 'call');
    h.act(0, 'check');
    for (let i = 0; i < 3; i++) {
      h.act(0, 'check');
      h.act(1, 'check');
    }
    expect(h.result!.won).toEqual({ 0: 20 });
    expect(h.result!.shown[1]).toBeDefined();
    expect(h.result!.best[0].key).toBe('pair');
  });

  it('everyone folds: winner takes pot without showing', () => {
    const h = mk([1000, 1000, 1000], 0);
    h.act(0, 'fold');
    h.act(1, 'fold');
    expect(h.isComplete).toBe(true);
    expect(h.result!.byFold).toBe(true);
    expect(h.result!.won).toEqual({ 2: 15 });
    expect(h.result!.shown).toEqual({});
  });
});

describe('all-in blinds and edge cases', () => {
  it('short big blind all-in from posting', () => {
    const h = mk([1000, 1000, 4], 0);
    expect(h.get(2)!.allIn).toBe(true);
    expect(h.currentBet).toBe(5); // sb posted more than the short bb
    h.act(0, 'call');
    h.act(1, 'check');
    expect(h.street).toBe('flop');
  });
  it('both players all-in from the blinds runs the board out', () => {
    const h = mk([5, 10], 0);
    expect(h.pendingRunout).toBe(true);
    h.finishRunout();
    expect(h.isComplete).toBe(true);
    expect(h.board.length).toBe(5);
    expect(total(h)).toBe(15);
  });
});

describe('timeouts', () => {
  it('auto-checks when checking is free', () => {
    const h = mk([1000, 1000], 0);
    h.act(0, 'call');
    expect(h.timeout().ok).toBe(true);
    expect(h.get(1)!.folded).toBe(false);
    expect(h.street).toBe('flop'); // BB's free option was auto-checked
  });
  it('auto-folds when facing a bet', () => {
    const h = mk([1000, 1000, 1000], 0);
    h.timeout();
    expect(h.get(0)!.folded).toBe(true);
  });
});

describe('leaving mid-hand', () => {
  it('player out of turn is folded and play continues', () => {
    const h = mk([1000, 1000, 1000, 1000], 0);
    h.forceFold(1);
    expect(h.get(1)!.folded).toBe(true);
    expect(h.toAct).toBe(3);
    h.act(3, 'call');
    h.act(0, 'call');
    expect(h.toAct).toBe(2); // skips folded SB
  });
  it('player on turn leaving folds and moves the action', () => {
    const h = mk([1000, 1000, 1000], 0);
    h.forceFold(0);
    expect(h.toAct).toBe(1);
  });
  it('leaving during an all-in runout keeps the hand (chips already committed)', () => {
    const h = mk([100, 100], 0);
    h.act(0, 'raise', 100);
    h.act(1, 'call');
    h.forceFold(1);
    expect(h.get(1)!.folded).toBe(false);
    h.finishRunout();
    expect(total(h)).toBe(200);
  });
  it('last opponent leaving ends the hand', () => {
    const h = mk([1000, 1000], 0);
    h.forceFold(1);
    expect(h.isComplete).toBe(true);
    expect(h.result!.won).toEqual({ 0: 15 });
  });
});

describe('secure shuffle', () => {
  it('produces a permutation of 52 distinct cards', () => {
    const d = shuffledDeck();
    expect(new Set(d).size).toBe(52);
    expect([...d].sort((a, b) => a - b)).toEqual(freshDeck());
  });
  it('fails closed on a broken random source', () => {
    expect(() => shuffle(freshDeck(), () => 99)).toThrow();
    expect(() => shuffle(freshDeck(), () => -1)).toThrow();
  });
  it('is roughly uniform for first card position (chi-square sanity)', () => {
    const counts = new Array(52).fill(0);
    const N = 20800;
    for (let i = 0; i < N; i++) counts[shuffledDeck()[0]]++;
    const exp = N / 52;
    const chi = counts.reduce((s, c) => s + (c - exp) ** 2 / exp, 0);
    expect(chi).toBeLessThan(110); // df=51, p~1e-6 threshold
  });
});
