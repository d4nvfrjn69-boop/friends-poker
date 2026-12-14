import { describe, it, expect } from 'vitest';
import { winnersOf, winCards } from '../../client/src/ui/winflash.ts';
import { resultTable } from '../e2e/fake-table.ts';

describe('neon win flash: who glows (server result only)', () => {
  it('showdown: the winner and the winner\'s shown best cards, not the loser\'s', () => {
    const t = resultTable(2, 'hero');
    expect([...winnersOf(t)]).toEqual([0]);
    const c = winCards(t);
    expect([...c.hole.get(0)!].sort()).toEqual(['As', 'Kd']);
    expect([...c.board].sort()).toEqual(['Js', 'Qs', 'Th'].sort());
    expect(c.hole.has(1)).toBe(false); // the loser's cards never flash
  });
  it('split pot: every winner glows', () => {
    const t = resultTable(6, 'split');
    expect([...winnersOf(t)].sort()).toEqual([0, 3]);
    // board 4c 5d 6h 9s Kd: the split winners' straight is 4-8, so the three board cards 4c 5d 6h glow plus both hole cards of each
    // winner (the old board Ah Kd Qs Jc Ts was itself the straight, so all five board cards glowed and every seat tied)
    const c = winCards(t);
    expect([...c.board].sort()).toEqual(['4c', '5d', '6h']);
    expect([...c.hole.get(0)!].sort()).toEqual(['7s', '8s']);
    expect([...c.hole.get(3)!].sort()).toEqual(['7h', '8d']);
  });
  it('fold-win: the seat glows, no card (nothing was shown)', () => {
    const t = resultTable(2, 'fold');
    expect([...winnersOf(t)]).toEqual([0]);
    const c = winCards(t);
    expect(c.board.size).toBe(0);
    expect(c.hole.size).toBe(0);
  });
  it('a player who only got an uncalled bet back is not a winner', () => {
    const t = resultTable(2, 'hero');
    t.result.pots.push({ amount: 400, winners: [1], handKey: null, uncalled: true });
    expect([...winnersOf(t)]).toEqual([0]);
  });
  it('mucked / unshown cards never glow, even if a best-cards list were present', () => {
    const t = resultTable(2, 'hero');
    t.seats[0].cards = null; // not face up for this viewer
    expect(winCards(t).hole.size).toBe(0);
    t.seats[0].cards = ['As', 'Kd'];
    t.seats[0].bestCards = ['As', 'Kd', 'Qs', 'Js', '2h']; // 2h is neither a face-up hole card nor on the board
    const c = winCards(t);
    expect([...c.board].sort()).toEqual(['Js', 'Qs']);
    expect(c.board.has('2h')).toBe(false);
  });
  it('bad or missing result: nobody glows', () => {
    for (const r of [null, undefined, {}, { pots: 'x' }, { pots: [null, { winners: 'x', uncalled: false }, { winners: [1.5, 'a'], uncalled: false }] }]) {
      const t: any = resultTable(2, 'hero');
      t.result = r;
      expect(winnersOf(t).size).toBe(0);
      expect(winCards(t).board.size).toBe(0);
    }
  });
});
