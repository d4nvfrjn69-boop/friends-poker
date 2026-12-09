import { describe, it, expect } from 'vitest';
import { evaluate, score7 } from '../../server/engine/evaluate.ts';
import { allInOdds } from '../../server/engine/odds.ts';
import { parseCards, shuffledDeck } from '../../server/engine/cards.ts';
import { Hand } from '../../server/engine/hand.ts';
import { deckFor, newServerSeed, commitOf } from '../../server/fair.ts';
import { verifyHand, cardName, deriveDeckAsync, webCryptoHmac, seedMessage } from '../../shared/fairness.ts';

const subtle = globalThis.crypto.subtle;

describe('fast evaluator matches the reference evaluator', () => {
  it('agrees on 20,000 random 7-card hands', () => {
    for (let i = 0; i < 20000; i++) {
      const c = shuffledDeck().slice(0, 7);
      expect(score7(c)).toBe(evaluate(c).score);
    }
  });
  it('agrees on tricky hands', () => {
    for (const h of ['Ac 2d 3h 4s 5c Kd Kh', 'As Ks Qs Js Ts 9s 8s', '7c 7d 7h 5s 5c 5d 2h', '2c 2d 2h 2s 3c 3d 3h', 'Ah Kh Qh Jh 9h 8h 2c']) {
      const c = parseCards(h);
      expect(score7(c)).toBe(evaluate(c).score);
    }
  });
});

describe('all-in odds', () => {
  const h = (seat: number, s: string) => ({ seat, hole: parseCards(s) });
  it('AA vs KK preflop is about 81-82% (seeded Monte Carlo, stated precision)', () => {
    const r = allInOdds([h(0, 'As Ah'), h(1, 'Kd Kc')], [], 42);
    expect(r.method).toBe('montecarlo');
    expect(r.samples).toBe(40000);
    expect(r.precision).toBeLessThanOrEqual(0.5);
    expect(r.players[0].win).toBeGreaterThan(80.5);
    expect(r.players[0].win).toBeLessThan(83);
    expect(r.players[1].win).toBeGreaterThan(17);
    expect(r.players[1].win).toBeLessThan(19.5);
  });
  it('same seed gives the same result', () => {
    const a = allInOdds([h(0, 'As Ah'), h(1, 'Kd Kc')], [], 7);
    const b = allInOdds([h(0, 'As Ah'), h(1, 'Kd Kc')], [], 7);
    expect(a).toEqual(b);
  });
  it('AKs vs QQ preflop is roughly a coin flip (~46/54)', () => {
    const r = allInOdds([h(0, 'As Ks'), h(1, 'Qd Qc')], [], 3);
    expect(r.players[0].win).toBeGreaterThan(44);
    expect(r.players[0].win).toBeLessThan(48.5);
  });
  it('flop is exact: set vs overpair', () => {
    const r = allInOdds([h(0, '7s 7h'), h(1, 'Ad Ac')], parseCards('7d 2c 9h'));
    expect(r.method).toBe('exact');
    expect(r.samples).toBe(990);
    expect(r.precision).toBe(0);
    expect(r.players[0].win + r.players[1].win + r.players[0].tie).toBeCloseTo(100, 5);
    expect(r.players[0].win).toBeGreaterThan(90);
  });
  it('turn is exact with 44 rivers; chopped boards count as ties', () => {
    const r = allInOdds([h(0, '2c 3d'), h(1, '2d 3c')], parseCards('Th Js Qd Kc'));
    expect(r.samples).toBe(44);
    expect(r.players[0].tie).toBeCloseTo(100, 5);
  });
  it('three-way odds sum to 100%', () => {
    const r = allInOdds([h(0, 'As Ah'), h(1, 'Kd Kc'), h(2, '7s 8s')], parseCards('2s 9s Qh'));
    const sumWin = r.players.reduce((a, p) => a + p.win, 0);
    expect(sumWin).toBeLessThanOrEqual(100.0001);
    expect(sumWin).toBeGreaterThan(95);
  });
  it('river: one board, exact result', () => {
    const r = allInOdds([h(0, 'As Ah'), h(1, 'Kd Kc')], parseCards('2s 9s Qh 3c 4d'));
    expect(r.samples).toBe(1);
    expect(r.players[0].win).toBe(100);
  });
  it('rejects duplicate cards', () => {
    expect(() => allInOdds([h(0, 'As Ah'), h(1, 'As Kc')], [])).toThrow();
  });
});

describe('commit-reveal shuffle', () => {
  const seeds = [
    { seat: 0, seed: 'aa'.repeat(16) },
    { seat: 3, seed: '0123456789abcdef0123456789abcdef' },
  ];
  it('is deterministic and a valid permutation', () => {
    const s = newServerSeed();
    const a = deckFor(s, 'T1', 5, seeds);
    expect(new Set(a).size).toBe(52);
    expect(deckFor(s, 'T1', 5, seeds)).toEqual(a);
    expect(deckFor(s, 'T1', 6, seeds)).not.toEqual(a);
  });
  it('every client seed changes the deck', () => {
    const s = newServerSeed();
    const a = deckFor(s, 'T1', 1, seeds);
    const b = deckFor(s, 'T1', 1, [seeds[0], { seat: 3, seed: '1'.repeat(32) }]);
    expect(a).not.toEqual(b);
  });
  it('browser (WebCrypto) derivation equals the server derivation', async () => {
    for (let i = 0; i < 25; i++) {
      const s = newServerSeed();
      const server = deckFor(s, 'ABC', i, seeds);
      const browser = await deriveDeckAsync(webCryptoHmac(subtle), s, seedMessage('ABC', i, seeds));
      expect(browser).toEqual(server);
    }
  });
  it('first-card position is roughly uniform', () => {
    const counts = new Array(52).fill(0);
    const N = 10400;
    for (let i = 0; i < N; i++) counts[deckFor(newServerSeed(), 'X', 1, [])[0]]++;
    const exp = N / 52;
    const chi = counts.reduce((a, c) => a + (c - exp) ** 2 / exp, 0);
    expect(chi).toBeLessThan(110);
  });

  async function playedRecord() {
    const serverSeed = newServerSeed();
    const commit = commitOf(serverSeed);
    const deck = deckFor(serverSeed, 'TBL', 9, seeds);
    const hand = new Hand({ players: [{ seat: 0, stack: 500 }, { seat: 3, stack: 500 }, { seat: 5, stack: 500 }], button: 5, smallBlind: 5, bigBlind: 10, deck });
    hand.act(hand.toAct!, 'raise', 500);
    hand.act(hand.toAct!, 'call');
    hand.act(hand.toAct!, 'call');
    hand.finishRunout();
    const dealOrder = hand.orderFrom(hand.button).map((p) => p.seat);
    const holes: Record<number, string[]> = {};
    for (const p of hand.players) holes[p.seat] = p.hole.map(cardName);
    return { table: 'TBL', handNo: 9, commit, serverSeed, clientSeeds: seeds, dealOrder, holes, board: hand.board.map(cardName) };
  }

  it('Verify this hand: a real hand verifies', async () => {
    const r = await playedRecord();
    const v = await verifyHand(subtle, r);
    expect(v.problems).toEqual([]);
    expect(v.ok).toBe(true);
  });
  it.each([
    ['wrong server seed (commit mismatch)', (r: any) => ({ ...r, serverSeed: r.serverSeed.replace(/^./, r.serverSeed[0] === 'a' ? 'b' : 'a') })],
    ['tampered board card', (r: any) => ({ ...r, board: [r.board[1], r.board[0], ...r.board.slice(2)] })],
    ['tampered hole card', (r: any) => ({ ...r, holes: { ...r.holes, 0: ['2c', '2d'] } })],
    ['tampered client seed', (r: any) => ({ ...r, clientSeeds: [{ seat: 0, seed: 'bb'.repeat(16) }, r.clientSeeds[1]] })],
    ['tampered commit', (r: any) => ({ ...r, commit: '0'.repeat(64) })],
    ['malformed seed', (r: any) => ({ ...r, serverSeed: 'zz' })],
  ])('tamper case fails verification: %s', async (_n, mutate) => {
    const r = await playedRecord();
    const v = await verifyHand(subtle, mutate(r));
    expect(v.ok).toBe(false);
  });
});

describe('displayed equity (win + split shares) always sums to 100', () => {
  const cards = (s: string) => parseCards(s.match(/../g)!.join(' '));
  const sum = (r: ReturnType<typeof allInOdds>) => r.players.reduce((a, p) => a + p.equity, 0);
  it('3-way full split on a royal board: 33.3% each, sum 100', () => {
    const r = allInOdds(
      [
        { seat: 0, hole: cards('2c3d') },
        { seat: 1, hole: cards('4h5c') },
        { seat: 2, hole: cards('6d7h') },
      ],
      cards('AsKsQsJsTs'),
    );
    for (const p of r.players) expect(p.equity).toBeCloseTo(100 / 3, 9);
    expect(sum(r)).toBeCloseTo(100, 9);
    for (const p of r.players) expect(p.win).toBe(0);
  });
  it('3-way partial splits (exact on the flop and turn, MC preflop) sum to 100', () => {
    const hands = [
      { seat: 0, hole: cards('AhKd') },
      { seat: 2, hole: cards('AcKs') },
      { seat: 5, hole: cards('7c7d') },
    ];
    const flop = allInOdds(hands, cards('Qh5s2d'));
    expect(flop.method).toBe('exact');
    expect(sum(flop)).toBeCloseTo(100, 9);
    expect(flop.players[0].tie).toBeGreaterThan(0); // AK vs AK split often
    expect(flop.players[0].equity).toBeCloseTo(flop.players[1].equity, 9);
    expect(sum(allInOdds(hands, cards('Qh5s2dTc')))).toBeCloseTo(100, 9);
    expect(sum(allInOdds(hands, [], 7, 5000))).toBeCloseTo(100, 6);
  });
  it('matches the independent cross-check: AhKh vs QsJs on Th7h2c = 86.566 / 13.434', () => {
    const r = allInOdds([{ seat: 0, hole: cards('AhKh') }, { seat: 1, hole: cards('QsJs') }], cards('Th7h2c'));
    expect(r.players[0].equity).toBeCloseTo(86.566, 2);
    expect(r.players[1].equity).toBeCloseTo(13.434, 2);
  });
});
