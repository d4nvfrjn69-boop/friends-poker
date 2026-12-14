import { describe, it, expect } from 'vitest';
import { Table } from '../../server/engine/table.ts';
import { DEFAULT_SETTINGS, validateSettings } from '../../server/engine/settings.ts';
import { shuffle, freshDeck } from '../../server/engine/cards.ts';
import { mulberry32 } from './helpers.ts';
import type { ActionType } from '../../server/engine/hand.ts';

const deckFrom = (rng: () => number) => shuffle(freshDeck(), (n) => Math.floor(rng() * n));

describe('table lifecycle', () => {
  it('button moves clockwise and skips empty seats', () => {
    const t = new Table({ ...DEFAULT_SETTINGS });
    t.sit('a', 'A', 0, 1000);
    t.sit('b', 'B', 3, 1000);
    t.sit('c', 'C', 7, 1000);
    const btns: number[] = [];
    for (let i = 0; i < 4; i++) {
      t.startHand(freshDeck());
      btns.push(t.button);
      while (!t.hand!.isComplete) t.hand!.pendingRunout ? t.hand!.stepRunout() : t.hand!.timeout();
      t.finishHand();
    }
    expect(btns).toEqual([0, 3, 7, 0]);
  });
  it('player joining mid-hand waits for the next hand', () => {
    const t = new Table({ ...DEFAULT_SETTINGS });
    t.sit('a', 'A', 0, 1000);
    t.sit('b', 'B', 1, 1000);
    t.startHand(freshDeck());
    expect(t.sit('c', 'C', 2, 1000).ok).toBe(true);
    expect(t.hand!.get(2)).toBeUndefined();
    expect(t.act('c', 'fold')).toEqual({ ok: false, error: 'notInHand' });
    while (!t.hand!.isComplete) t.hand!.pendingRunout ? t.hand!.stepRunout() : t.hand!.timeout();
    t.finishHand();
    t.startHand(freshDeck());
    expect(t.hand!.get(2)).toBeDefined();
  });
  it('player leaving mid-hand is folded and refunded at hand end', () => {
    const t = new Table({ ...DEFAULT_SETTINGS, smallBlind: 25, bigBlind: 50 });
    t.sit('a', 'A', 0, 1000);
    t.sit('b', 'B', 1, 1000);
    t.sit('c', 'C', 2, 1000);
    t.startHand(freshDeck()); // button 0, sb 1, bb 2
    expect(t.stand('b')).toBeNull(); // SB leaves after posting 25
    expect(t.seats[1]!.leaving).toBe(true);
    t.act('a', 'fold');
    expect(t.hand!.isComplete).toBe(true);
    const refunds = t.finishHand();
    expect(refunds).toEqual([{ playerId: 'b', chips: 975 }]);
    expect(t.seats[1]).toBeNull();
    expect(t.seats[2]!.stack).toBe(1025);
  });
  it('standing between hands refunds immediately', () => {
    const t = new Table({ ...DEFAULT_SETTINGS });
    t.sit('a', 'A', 0, 1000);
    expect(t.stand('a')).toEqual({ playerId: 'a', chips: 1000 });
  });
  it('seat validation', () => {
    const t = new Table({ ...DEFAULT_SETTINGS, maxSeats: 4 });
    expect(t.sit('a', 'A', 4, 100).ok).toBe(false);
    expect(t.sit('a', 'A', -1, 100).ok).toBe(false);
    expect(t.sit('a', 'A', 1.5, 100).ok).toBe(false);
    expect(t.sit('a', 'A', 0, 100).ok).toBe(true);
    expect(t.sit('a', 'A', 1, 100)).toEqual({ ok: false, error: 'alreadySeated' });
    expect(t.sit('b', 'B', 0, 100)).toEqual({ ok: false, error: 'seatTaken' });
  });
  it('settings change mid-hand applies next hand; cannot shrink seats under players', () => {
    const t = new Table({ ...DEFAULT_SETTINGS });
    t.sit('a', 'A', 0, 1000);
    t.sit('b', 'B', 5, 1000);
    t.startHand(freshDeck());
    expect(t.changeSettings({ ...DEFAULT_SETTINGS, maxSeats: 4 })).toEqual({ ok: false, error: 'seatsInUse' });
    expect(t.changeSettings({ ...DEFAULT_SETTINGS, smallBlind: 50, bigBlind: 100 }).ok).toBe(true);
    expect(t.hand!.bigBlind).toBe(DEFAULT_SETTINGS.bigBlind);
    while (!t.hand!.isComplete) t.hand!.pendingRunout ? t.hand!.stepRunout() : t.hand!.timeout();
    t.finishHand();
    t.startHand(freshDeck());
    expect(t.hand!.bigBlind).toBe(100);
  });
  it('sitting-out players are not dealt in', () => {
    const t = new Table({ ...DEFAULT_SETTINGS });
    t.sit('a', 'A', 0, 1000);
    t.sit('b', 'B', 1, 1000);
    t.sit('c', 'C', 2, 1000);
    t.seats[2]!.sittingOut = true;
    t.startHand(freshDeck());
    expect(t.hand!.players.length).toBe(2);
  });
});

describe('settings validation (fail closed)', () => {
  it.each([
    [{ ...DEFAULT_SETTINGS }, true],
    [{ ...DEFAULT_SETTINGS, maxSeats: 1 }, false],
    [{ ...DEFAULT_SETTINGS, maxSeats: 10 }, false],
    [{ ...DEFAULT_SETTINGS, smallBlind: 0 }, false],
    [{ ...DEFAULT_SETTINGS, smallBlind: 60, bigBlind: 50 }, false],
    [{ ...DEFAULT_SETTINGS, bigBlind: 600 }, false],
    [{ ...DEFAULT_SETTINGS, turnSeconds: 5 }, false],
    [{ ...DEFAULT_SETTINGS, startingStack: 1e9 }, false],
    [{ ...DEFAULT_SETTINGS, startingStack: '5000' }, false],
    [{ ...DEFAULT_SETTINGS, extra: 1 }, false],
    [null, false],
    [[1, 2], false],
  ])('%j -> %s', (input, ok) => {
    expect(validateSettings(input).ok).toBe(ok);
  });
});

describe('chip conservation over thousands of randomized hands', () => {
  it('total chips are constant; stacks never negative', () => {
    const rng = mulberry32(20261208);
    let handsPlayed = 0;
    let sidePotHands = 0;
    let splitHands = 0;
    for (let game = 0; game < 40; game++) {
      const t = new Table({ ...DEFAULT_SETTINGS, smallBlind: 5, bigBlind: 10 });
      const n = 2 + Math.floor(rng() * 8);
      let bank = 0; // chips refunded to wallets
      let injected = 0; // rebuys and new players
      let nextId = n;
      for (let i = 0; i < n; i++) t.sit('p' + i, 'P' + i, i, 50 + Math.floor(rng() * 2000));
      const start0 = t.chipsOnTable();
      const start = () => start0 + injected;
      for (let k = 0; k < 80 && t.canStart(); k++) {
        t.startHand(deckFrom(rng));
        handsPlayed++;
        let guard = 0;
        while (!t.hand!.isComplete) {
          if (guard++ > 500) throw new Error('hand did not finish');
          if (t.hand!.pendingRunout) {
            t.hand!.stepRunout();
            expect(t.chipsOnTable() + bank).toBe(start());
            continue;
          }
          const seat = t.hand!.toAct!;
          const pid = t.seats[seat]!.playerId;
          const L = t.hand!.legal(seat)!;
          const r = rng();
          let res;
          if (r < 0.01) {
            const out = t.stand(pid);
            if (out) bank += out.chips;
            continue;
          } else if (r < 0.06) res = t.hand!.timeout();
          else if (r < 0.15) res = t.act(pid, 'fold');
          else if (r < 0.55) res = t.act(pid, L.canCheck ? 'check' : 'call');
          else if (L.canRaise) {
            const amt = r > 0.9 ? L.maxRaiseTo : L.minRaiseTo + Math.floor(rng() * (L.maxRaiseTo - L.minRaiseTo + 1));
            res = t.act(pid, 'raise', amt);
          } else res = t.act(pid, (L.canCheck ? 'check' : 'call') as ActionType);
          expect(res.ok).toBe(true);
          // invariant mid-hand
          expect(t.chipsOnTable() + bank).toBe(start());
          for (const p of t.hand!.players) expect(p.stack).toBeGreaterThanOrEqual(0);
        }
        const res = t.hand!.result!;
        if (res.pots.filter((p) => !p.uncalled).length > 1) sidePotHands++;
        if (res.pots.some((p) => p.winners.length > 1)) splitHands++;
        const won = Object.values(res.won).reduce((a, b) => a + b, 0);
        expect(won).toBe(t.hand!.potTotal);
        for (const r2 of t.finishHand()) bank += r2.chips;
        expect(t.chipsOnTable() + bank).toBe(start());
        for (const s of t.seats) if (s) expect(s.stack).toBeGreaterThanOrEqual(0);
        // rebuy busted players, refill empty seats sometimes (players joining between hands)
        t.seats.forEach((s, i) => {
          if (s && s.stack === 0) {
            const amt = 50 + Math.floor(rng() * 1500);
            expect(t.addChips(s.playerId, amt).ok).toBe(true);
            injected += amt;
          } else if (!s && i < n && rng() < 0.3) {
            const amt = 50 + Math.floor(rng() * 1500);
            t.sit('p' + nextId, 'P' + nextId++, i, amt);
            injected += amt;
          }
        });
        expect(t.chipsOnTable() + bank).toBe(start());
      }
    }
    expect(handsPlayed).toBeGreaterThan(2000);
    expect(sidePotHands).toBeGreaterThan(20);
    expect(splitHands).toBeGreaterThan(5);
    console.log(`conservation: ${handsPlayed} hands, ${sidePotHands} with side pots, ${splitHands} with split pots`);
  });
});
