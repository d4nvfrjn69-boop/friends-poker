import { describe, it, expect } from 'vitest';
import { endedBets, betsEnded } from '../../client/src/ui/chipslide.tsx';
import { customTable } from '../e2e/fake-table.ts';

const g = (prev: any, next: any) => endedBets(prev, next, () => ({})).map((x) => `${x.seat}:${x.amount}:${x.target}`);

describe('chip slide: what happens to the bets when a round ends', () => {
  it('next street: every bet was swept into the pot', () => {
    const a = customTable([1000, 1000, 500], []);
    const b = customTable([1000, 1000, 500], [], 'street');
    expect(betsEnded(a, b)).toBe(true);
    expect(g(a, b)).toEqual(['0:1000:pot', '1:1000:pot', '2:500:pot']);
  });
  it('fold-win with an uncalled bet: the uncalled part goes back to the bettor, the called part to the pot', () => {
    const a = customTable([1000, 300], [1]);
    const b = customTable([1000, 300], [1], 'over', { 0: 700 });
    expect(betsEnded(a, b)).toBe(true);
    expect(g(a, b)).toEqual(['0:700:seat', '0:300:pot', '1:300:pot']);
  });
  it('fold-win where every bet was called: all slide to the pot', () => {
    const a = customTable([300, 300], [1]);
    const b = customTable([300, 300], [1], 'over');
    expect(g(a, b)).toEqual(['0:300:pot', '1:300:pot']);
  });
  it('the client follows the server field, it does not work the return out itself', () => {
    const a = customTable([1000, 300], [1]);
    // server says nothing was returned although the bets differ: everything slides to the pot
    expect(g(a, customTable([1000, 300], [1], 'over', {}))).toEqual(['0:1000:pot', '1:300:pot']);
  });
  it('fail closed: hand.returned missing or not adding up animates nothing', () => {
    const a = customTable([1000, 300], [1]);
    const bad: any[] = [null, [], '700', 5, { 0: -1 }, { 0: 1001 }, { 0: 1.5 }, { 0: '700' }, { 7: 100 }, { x: 1 }];
    for (const r of bad) expect(g(a, customTable([1000, 300], [1], 'over', r)), JSON.stringify(r)).toEqual([]);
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
  it('stale field: returned from the previous round is not used on the next round\'s sweep', () => {
    const a = customTable([1000, 300], [1]); // preflop bets
    // the server still carries the flop round's tag (or no tag at all): not the round that just ended -> no animation
    expect(g(a, customTable([1000, 300], [1], 'over', { 0: 700 }, 'flop'))).toEqual([]);
    expect(g(a, customTable([1000, 300], [1], 'over', { 0: 700 }, null))).toEqual([]);
    // the same field with the right tag is used
    expect(g(a, customTable([1000, 300], [1], 'over', { 0: 700 }, 'preflop'))).toEqual(['0:700:seat', '0:300:pot', '1:300:pot']);
  });
});
