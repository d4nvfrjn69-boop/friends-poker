import { describe, it, expect } from 'vitest';
import { endedBets, endingOf } from '../../client/src/ui/chipslide.tsx';
import { customTable } from '../e2e/fake-table.ts';

const g = (prev: any, next: any) => endedBets(prev, next, false).map((x) => `${x.seat}:${x.amount}:${x.target}`);

describe('chip slide: what happens to the bets when a round ends', () => {
  it('next street: every bet was swept into the pot', () => {
    const a = customTable([1000, 1000, 500], []);
    const b = customTable([1000, 1000, 500], [], 'street');
    expect(endingOf(a, b)).toBe('street');
    expect(g(a, b)).toEqual(['0:1000:pot', '1:1000:pot', '2:500:pot']);
  });
  it('fold-win with an uncalled bet: the uncalled part goes back to the bettor, the called part to the pot', () => {
    const a = customTable([1000, 300], [1]);
    const b = customTable([1000, 300], [1], 'over');
    expect(endingOf(a, b)).toBe('over');
    expect(g(a, b)).toEqual(['0:700:seat', '0:300:pot', '1:300:pot']);
  });
  it('fold-win where every bet was called: all slide to the pot', () => {
    const a = customTable([300, 300], [1]);
    const b = customTable([300, 300], [1], 'over');
    expect(g(a, b)).toEqual(['0:300:pot', '1:300:pot']);
  });
  it('a folded player never gets a return', () => {
    const a = customTable([100, 900], [1]); // seat 1 bet 900 and then folded? not reachable, but must not send chips back to a folder
    const b = customTable([100, 900], [1], 'over');
    expect(g(a, b).filter((x) => x.endsWith(':seat'))).toEqual([]);
  });
  it('fail closed: a new hand, another table or a bet that only shrank animates nothing', () => {
    const a = customTable([1000, 300], []);
    const nextHand = customTable([0, 0], []);
    nextHand.handNo = 2;
    expect(g(a, nextHand)).toEqual([]);
    const other = customTable([0, 0], [], 'street');
    other.id = 'ZZZZZZZZZZZZZZZZ';
    expect(g(a, other)).toEqual([]);
    const shrunk = customTable([500, 300], []);
    expect(g(a, shrunk)).toEqual([]);
  });
});
