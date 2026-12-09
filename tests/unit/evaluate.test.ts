import { describe, it, expect } from 'vitest';
import { evaluate } from '../../server/engine/evaluate.ts';
import { parseCards } from '../../server/engine/cards.ts';

const ev = (s: string) => evaluate(parseCards(s));

describe('hand categories', () => {
  it.each([
    ['As Ks Qs Js Ts 2c 3d', 'royalFlush'],
    ['9h 8h 7h 6h 5h Ac Ad', 'straightFlush'],
    ['5d 4d 3d 2d Ad Kc Kh', 'straightFlush'],
    ['7c 7d 7h 7s 2c 3d 9h', 'quads'],
    ['Kc Kd Kh 2s 2c 3d 9h', 'fullHouse'],
    ['Ah 9h 7h 4h 2h Kc Qd', 'flush'],
    ['Ac 2d 3h 4s 5c Kd 9h', 'straight'],
    ['Tc Jd Qh Ks Ac 2d 3h', 'straight'],
    ['Qc Qd Qh 2s 7c 9d Jh', 'trips'],
    ['Qc Qd 2h 2s 7c 9d Jh', 'twoPair'],
    ['Qc Qd 3h 2s 7c 9d Jh', 'pair'],
    ['Ac Qd 3h 2s 7c 9d Jh', 'highCard'],
  ])('%s is %s', (cards, key) => {
    expect(ev(cards).key).toBe(key);
  });
});

describe('comparisons (left beats right, or ties)', () => {
  const cases: [string, string, 1 | 0 | -1, string][] = [
    ['6c 2d 3h 4s 5c Kd 9h', 'Ac 2d 3h 4s 5c Kd 9h', 1, 'six-high straight beats wheel'],
    ['Ac 2d 3h 4s 5c Kd 9h', 'Kc Kd 3h 4s 7c 2d 9h', 1, 'wheel beats a pair'],
    ['Ac Ad Kh 7s 5c 3d 2h', 'Ac Ad Qh 7s 5c 3d 2h', 1, 'pair of aces, king kicker beats queen kicker'],
    ['Ac Ad Kh Ks 9c 3d 2h', 'Ac Ad Kh Ks 8c 3d 2h', 1, 'two pair kicker'],
    ['Ac Ad 2h 2s Kc 3d 4h', 'Kc Kd Qh Qs Jc 3d 4h', 1, 'aces up beats kings up'],
    ['Ah Kh 9h 7h 2h', 'Ah Kh 9h 7h 3h', -1, 'flush last-card kicker'],
    ['Kc Kd Kh 2s 2c', 'Qc Qd Qh As Ac', 1, 'full house compares trips first'],
    ['As Ks Qd Jh Tc', 'Ad Kd Qs Jc Th', 0, 'same straight ties'],
    ['2c 2d 5h 5s Ac Kd Kh', '3c 3d 5h 5s Ac Kd Kh', 0, 'both play kings and fives with an ace kicker'],
    ['7c 7d 7h 7s Ac', '7c 7d 7h 7s Kc', 1, 'quads kicker'],
  ];
  it.each(cases)('%s vs %s -> %s (%s)', (a, b, want) => {
    const x = ev(a).score;
    const y = ev(b).score;
    expect(Math.sign(x - y)).toBe(want);
  });
  it('wheel straight flush loses to six-high straight flush', () => {
    expect(ev('6d 5d 4d 3d 2d').score).toBeGreaterThan(ev('5d 4d 3d 2d Ad').score);
  });
  it('rejects duplicate cards and wrong counts', () => {
    expect(() => ev('As As Kd Qd Jd')).toThrow();
    expect(() => ev('As Kd Qd Jd')).toThrow();
  });
  it('returns the five best cards', () => {
    const v = ev('As Ks Qs Js Ts 2c 3d');
    expect(v.best.length).toBe(5);
  });
});
