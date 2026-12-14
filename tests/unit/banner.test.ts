import { describe, it, expect } from 'vitest';
import { Hand } from '../../server/engine/hand.ts';
import { freshDeck } from '../../server/engine/cards.ts';

const mk = (stacks: number[], button = 0) => new Hand({ players: stacks.map((stack, seat) => ({ seat, stack })), button, smallBlind: 50, bigBlind: 100, deck: freshDeck() });

/** Play a hand to the end: everyone shoves (all-in) or calls. */
function shoveAll(h: Hand) {
  let guard = 0;
  while (!h.isComplete && guard++ < 50) {
    const s = h.toAct;
    if (s === null || s === undefined) break;
    const L = h.legal(s);
    if (!L) break;
    if (L.canRaise) h.act(s, 'raise', L.maxRaiseTo);
    else if (L.canCall) h.act(s, 'call');
    else h.act(s, 'check');
  }
}

describe('result banner amounts come from the engine award per winner', () => {
  it('every pot of a finished hand has shares for its winners that add up to the pot', () => {
    for (const stacks of [[1000, 1000, 1000], [1000, 3000, 5000, 7000], [2000, 2000]]) {
      const h = mk(stacks);
      shoveAll(h);
      h.finishRunout();
      const r = h.result!;
      expect(r).toBeTruthy();
      for (const p of r.pots) {
        const sum = p.winners.reduce((a, w) => a + (p.shares[w] ?? 0), 0);
        expect(sum).toBe(p.amount);
        for (const w of p.winners) expect(p.shares[w]).toBeGreaterThan(0);
      }
    }
  });
});
