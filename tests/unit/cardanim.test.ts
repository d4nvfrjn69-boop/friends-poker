import { describe, it, expect } from 'vitest';
import { cardPlan, foldedSeats, winnerSeats, dealOrder, dealStep, BOARD_GAP_MS, FLIP_MS, FLOP_STAGGER_MS, DEAL_FLY_MS } from '../../client/src/ui/cardanim.ts';
import { handView, showdownView, BOARD } from '../e2e/card-anim-views.ts';

describe('card animation plan (display only, from two server views)', () => {
  it('a new hand: two rounds, one card each, from left of the button, even stagger', () => {
    const prev = handView(6, 1, BOARD);
    const next = handView(6, 2, []);
    const p = cardPlan(prev, next, false);
    expect(dealOrder(next)).toEqual([4, 5, 0, 1, 2, 3]);
    expect(p.deal.map((d) => d.ck)).toEqual(['h4-0', 'h5-0', 'h0-0', 'h1-0', 'h2-0', 'h3-0', 'h4-1', 'h5-1', 'h0-1', 'h1-1', 'h2-1', 'h3-1']);
    const step = dealStep(12);
    expect(p.deal.map((d) => d.delay)).toEqual(p.deal.map((_, i) => i * step));
    expect(p.board).toEqual([]);
    expect(p.reveal).toEqual([]);
  });
  it('pacing (Gork): each dealt card flies 350-450 ms, 120-150 ms between cards, even at a full table', () => {
    expect(DEAL_FLY_MS).toBeGreaterThanOrEqual(350);
    expect(DEAL_FLY_MS).toBeLessThanOrEqual(450);
    for (const c of [2, 4, 12, 18]) { expect(dealStep(c)).toBeGreaterThanOrEqual(120); expect(dealStep(c)).toBeLessThanOrEqual(150); }
  });
  it('seats without cards are skipped; the stagger stays near 1.1 s for a full table', () => {
    const next = handView(9, 2, []);
    next.seats[4].hasCards = false;
    expect(dealOrder(next)).toEqual([4, 5, 6, 7, 8, 0, 1, 2, 3].filter((s) => s !== 4));
    expect(dealStep(18)).toBeLessThanOrEqual(150);
  });
  it('no animation for the first view, another table, or the first view after a (re)connect', () => {
    const prev = handView(6, 1, BOARD);
    const next = handView(6, 2, []);
    expect(cardPlan(null, next, false).deal).toEqual([]);
    expect(cardPlan(prev, next, true).deal).toEqual([]);
    expect(cardPlan({ ...prev, id: 'OTHER' }, next, false).deal).toEqual([]);
    expect(cardPlan(next, next, false).deal).toEqual([]);
  });
  it('board: flop staggered about 150 ms, then turn, then river, each its own flip; a runout in one view keeps that order', () => {
    const pre = handView(6, 1, []);
    const flop = handView(6, 1, BOARD.slice(0, 3));
    const turn = handView(6, 1, BOARD.slice(0, 4));
    const river = handView(6, 1, BOARD);
    expect(FLOP_STAGGER_MS).toBeGreaterThanOrEqual(120);
    expect(FLOP_STAGGER_MS).toBeLessThanOrEqual(180);
    expect(FLIP_MS).toBeGreaterThanOrEqual(450);
    expect(FLIP_MS).toBeLessThanOrEqual(500);
    expect(cardPlan(pre, flop, false).board).toEqual([{ ck: 'b0', delay: 0 }, { ck: 'b1', delay: FLOP_STAGGER_MS }, { ck: 'b2', delay: 2 * FLOP_STAGGER_MS }]);
    expect(cardPlan(flop, turn, false).board).toEqual([{ ck: 'b3', delay: 0 }]);
    expect(cardPlan(turn, river, false).board).toEqual([{ ck: 'b4', delay: 0 }]);
    expect(cardPlan(pre, river, false).board.map((b) => b.delay)).toEqual([0, FLOP_STAGGER_MS, 2 * FLOP_STAGGER_MS, 2 * FLOP_STAGGER_MS + BOARD_GAP_MS, 2 * FLOP_STAGGER_MS + 2 * BOARD_GAP_MS]);
    expect(cardPlan(flop, river, false).board).toEqual([{ ck: 'b3', delay: 0 }, { ck: 'b4', delay: BOARD_GAP_MS }]);
    // each street's flip finishes before the next one starts
    expect(BOARD_GAP_MS).toBeGreaterThanOrEqual(FLIP_MS + 120);
    // a board that does not continue the old one (not the same cards) is not animated
    const odd = handView(6, 1, ['Ah', 'Ad', 'Ac', 'As']);
    expect(cardPlan(flop, odd, false).board).toEqual([]);
  });
  it('showdown: only opponents whose faces just arrived flip, and the win shine is on', () => {
    const river = handView(6, 1, BOARD);
    const sd = showdownView(6, 1);
    const p = cardPlan(river, sd, false);
    expect(p.reveal.map((r) => r.ck)).toEqual(['h3-0', 'h3-1']);
    expect(p.winShine).toBe(true);
    expect(p.board).toEqual([]);
    // the same showdown view again (a re-send): nothing
    expect(cardPlan(sd, { ...sd }, false).reveal).toEqual([]);
    // a result that is simply there after a reconnect: nothing
    expect(cardPlan(river, sd, true)).toEqual({ deal: [], board: [], reveal: [], winShine: false, fold: [], potWin: [] });
  });
  it('the reveal waits for board cards that arrive in the same view', () => {
    const turn = handView(6, 1, BOARD.slice(0, 4));
    const p = cardPlan(turn, showdownView(6, 1), false);
    expect(p.board).toEqual([{ ck: 'b4', delay: 0 }]);
    expect(p.reveal.map((r) => r.delay)).toEqual([FLIP_MS, FLIP_MS]); // both opponent cards turn together
  });
});

describe('fold dissolve and pot-to-winner plan (Gork #36 motion fail, Dec 16)', () => {
  it('a player who had cards and folded in this view dissolves; nobody else', () => {
    const prev = handView(6, 2, []);
    const next = structuredClone(prev);
    next.seats[2].folded = true;
    next.seats[2].hasCards = false;
    expect(foldedSeats(prev, next)).toEqual([2]);
    expect(cardPlan(prev, next, false).fold).toEqual([2]);
  });
  it('fails closed: other hand, other player in the seat, already folded, or no cards before', () => {
    const prev = handView(6, 2, []);
    const other = structuredClone(prev); other.handNo = 3; other.seats[2].folded = true;
    expect(foldedSeats(prev, other)).toEqual([]);
    const swapped = structuredClone(prev); swapped.seats[2].folded = true; swapped.seats[2].playerId = 'zz';
    expect(foldedSeats(prev, swapped)).toEqual([]);
    const noCards = structuredClone(prev); noCards.seats[2].hasCards = false; noCards.seats[2].cards = null;
    const nc2 = structuredClone(noCards); nc2.seats[2].folded = true;
    expect(foldedSeats(noCards, nc2)).toEqual([]);
    expect(foldedSeats(null, prev)).toEqual([]);
    expect(cardPlan(prev, other, true).fold).toEqual([]);
  });
  it('winners: each winning seat once; uncalled and malformed pots give nothing', () => {
    const t: any = { seats: [{}, {}, {}], result: { pots: [{ winners: [1] }, { winners: [1, 2] }, { winners: [0], uncalled: true }, null, { winners: ['x', 9] }] } };
    expect(winnerSeats(t)).toEqual([1, 2]);
    expect(winnerSeats({ seats: [{}], result: { pots: 'no' } })).toEqual([]);
    expect(winnerSeats(null)).toEqual([]);
  });
  it('showdown result: the pot slides to the winner along with the shine', () => {
    const prev = handView(6, 2, BOARD);
    const next = showdownView(6, 2);
    const p = cardPlan(prev, next, false);
    expect(p.winShine).toBe(true);
    expect(p.potWin.length).toBeGreaterThan(0);
  });
});
