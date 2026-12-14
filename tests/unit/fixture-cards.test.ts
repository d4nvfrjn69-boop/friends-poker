import { describe, expect, it } from 'vitest';
import { showdownAll } from '../e2e/fake-table.ts';
import { resultTable } from '../e2e/fake-table.ts';

const RANK = '23456789TJQKA';
// best 5-card hand category of 7 cards: returns [category, tiebreaks]; category 4 = straight
function best(cards: string[]) {
  const rs = cards.map((c) => RANK.indexOf(c[0] === 'T' ? 'T' : c[0]));
  const suits: Record<string, number[]> = {};
  cards.forEach((c, i) => (suits[c[1]] ??= []).push(rs[i]));
  const set = new Set(rs);
  if (set.has(12)) set.add(-1); // wheel
  let straight = -9;
  for (let hi = 12; hi >= 3; hi--) if ([0, 1, 2, 3, 4].every((k) => set.has(hi - k))) { straight = hi; break; }
  const flush = Object.values(suits).some((a) => a.length >= 5);
  const counts: Record<number, number> = {};
  rs.forEach((r) => (counts[r] = (counts[r] ?? 0) + 1));
  const groups = Object.entries(counts).map(([r, c]) => [c, +r]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  let cat = 0;
  if (flush && straight >= 0) cat = 8;
  else if (groups[0][0] === 4) cat = 7;
  else if (groups[0][0] === 3 && groups[1]?.[0] >= 2) cat = 6;
  else if (flush) cat = 5;
  else if (straight >= 0) cat = 4;
  else if (groups[0][0] === 3) cat = 3;
  else if (groups[0][0] === 2 && groups[1]?.[0] === 2) cat = 2;
  else if (groups[0][0] === 2) cat = 1;
  return [cat, straight];
}
const cmp = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1];

describe('mock showdown fixture (Paul r1 on pack 0532, non-blocking 6)', () => {
  for (const n of [2, 3, 6, 9]) {
    it(`${n} seats: no card is used twice`, () => {
      const v = showdownAll(n) as any;
      const all: string[] = [...v.hand.board];
      for (const s of v.seats) if (s && s.cards) all.push(...s.cards);
      expect(new Set(all).size, all.join(' ')).toBe(all.length);
    });
    it(`${n} seats: only the two split winners have the best hand`, () => {
      const v = showdownAll(n) as any;
      const board: string[] = v.hand.board;
      const winners: number[] = v.result.pots[0].winners;
      const scores = v.seats.map((s: any, i: number) => (s && s.cards ? { i, sc: best([...board, ...s.cards]) } : null)).filter(Boolean);
      const top = scores.map((x: any) => x.sc).sort((a: number[], b: number[]) => cmp(b, a))[0];
      const bestSeats = scores.filter((x: any) => cmp(x.sc, top) === 0).map((x: any) => x.i).sort();
      expect(bestSeats).toEqual([...winners].sort());
    });
  }
  it('resultTable split: the board alone is not a straight', () => {
    const v = resultTable(6, 'split') as any;
    expect(best(v.hand.board)[0]).toBeLessThan(4);
  });
});
