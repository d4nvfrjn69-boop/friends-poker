import { describe, it, expect } from 'vitest';
import { Hand } from '../../server/engine/hand.ts';
import { freshDeck } from '../../server/engine/cards.ts';
import { sliderLabels } from '../../client/src/ui/slider.ts';

const mk = (stacks: number[], button: number, sb = 50, bb = 100) =>
  new Hand({ players: stacks.map((stack, seat) => ({ seat, stack })), button, smallBlind: sb, bigBlind: bb, deck: freshDeck() });

describe('raise slider labels (Paul r1)', () => {
  it('real play: a raise that can only be all-in has minRaiseTo === maxRaiseTo', () => {
    // 3 players, button 0: SB seat 1 has 150 (posts 50, 100 behind), BB seat 2. UTG (button) calls 100.
    const h = mk([1000, 150, 1000], 0);
    expect(h.act(0, 'call').ok).toBe(true);
    const L = h.legal(1)!;
    expect(L.canRaise).toBe(true); // 100 behind > 50 to call
    expect(L.minRaiseTo).toBe(150); // a full raise (to 200) is more than the stack: only all-in
    expect(L.maxRaiseTo).toBe(150);
    // a wide case: the same with big stacks (a Sit & Go/room late in the night)
    const w = mk([1_000_000, 150_000, 1_000_000], 0, 50_000, 100_000);
    expect(w.act(0, 'call').ok).toBe(true);
    const W = w.legal(1)!;
    expect(W.minRaiseTo).toBe(W.maxRaiseTo);
    // and the all-in raise is accepted at that amount
    expect(w.act(1, 'raise', W.maxRaiseTo).ok).toBe(true);
  });
  it('min === max: one label (the amount), no duplicates', () => {
    expect(sliderLabels(150_000, 150_000, 150_000)).toEqual({ single: true, min: null, amt: 150_000, max: null });
    // defensive: amount outside the range still shows the only legal amount
    expect(sliderLabels(150, 120, 150)).toEqual({ single: true, min: null, amt: 150, max: null });
  });
  it('a real range keeps all three labels', () => {
    expect(sliderLabels(200, 200, 1000)).toEqual({ single: false, min: 200, amt: 200, max: 1000 });
    expect(sliderLabels(200, 650, 1000)).toEqual({ single: false, min: 200, amt: 650, max: 1000 });
  });
});
