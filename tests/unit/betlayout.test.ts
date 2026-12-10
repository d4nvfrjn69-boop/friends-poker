import { describe, it, expect } from 'vitest';
import { placeBets, type Rect } from '../../client/src/ui/betlayout.ts';
import { ringFor, compactSeats, denseSeats } from '../../client/src/ui/betpos.ts';

const hit = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('placeBets', () => {
  const stage = { w: 390, h: 560 };
  const pot = { x: 195, y: 300 };
  const seats: Rect[] = [];
  for (let i = 0; i < 4; i++) { seats.push({ x: 4, y: 4 + i * 58, w: 100, h: 51 }); seats.push({ x: 286, y: 4 + i * 58, w: 100, h: 51 }); }
  const bets = seats.map((from, seat) => ({ seat, w: 112, h: 28, from }));
  const out = placeBets(stage, [...seats, { x: 140, y: 280, w: 110, h: 40 }], pot, bets);
  const rects = bets.map((b) => ({ ...out.get(b.seat)!, w: b.w, h: b.h }));

  it('places every pill, on screen, clear of every seat and the pot', () => {
    expect(out.size).toBe(8);
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(0); expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(stage.w); expect(r.y + r.h).toBeLessThanOrEqual(stage.h);
      for (const s of seats) expect(hit(r, s)).toBe(false);
      expect(hit(r, { x: 140, y: 280, w: 110, h: 40 })).toBe(false);
    }
  });
  it('never overlaps two pills', () => {
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) expect(hit(rects[i], rects[j])).toBe(false);
  });
  it('is deterministic', () => {
    expect([...placeBets(stage, [...seats, { x: 140, y: 280, w: 110, h: 40 }], pot, bets)]).toEqual([...out]);
  });
});

describe('seat ring', () => {
  it('compact on phone 6..9 players, dense on landscape 8..9', () => {
    expect([5, 6, 9, 10].map((m) => compactSeats(m, true))).toEqual([false, true, true, false]);
    expect([7, 8, 9].map((m) => denseSeats(m, false))).toEqual([false, true, true]);
    expect(denseSeats(9, true)).toBe(false);
  });
  it('a watcher (index 0) never gets a hand-placed seat index out of range', () => {
    for (const m of [2, 3, 6, 8, 9]) for (const portrait of [true, false]) {
      const r = ringFor(0, m, false, portrait);
      expect(Number.isFinite(r.k) && Number.isFinite(r.m)).toBe(true);
      expect(r.m).toBeGreaterThanOrEqual(2);
    }
  });
});
