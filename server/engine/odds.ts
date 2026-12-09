// All-in equity: exact enumeration whenever the remaining boards are <= EXACT_LIMIT
// (always true on the flop: 990 boards, turn: 44, river: 1); preflop uses a seeded
// Monte Carlo of MC_SAMPLES boards with the stated 95% precision.
import { Card } from './cards.ts';
import { score7 } from './evaluate.ts';

export interface Equity {
  seat: number;
  win: number; // 0..100 (percent, outright wins)
  tie: number; // 0..100 (percent of boards that end in a split for this player)
  /** Displayed equity: win + sum over splits of 1/(players sharing). All players sum to 100. */
  equity: number;
}

export interface OddsResult {
  method: 'exact' | 'montecarlo';
  samples: number;
  precision: number; // ± percentage points (95%) for Monte Carlo, 0 for exact
  players: Equity[];
}

export const EXACT_LIMIT = 50000;
export const MC_SAMPLES = 40000; // 95% half-width <= 0.49 percentage points

function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
}

/** Small deterministic PRNG for sampling (not used for dealing). */
function xorshift(seed: number) {
  let x = seed >>> 0 || 0x9e3779b9;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 4294967296;
  };
}

export function allInOdds(hands: { seat: number; hole: Card[] }[], board: Card[], seed = 1, samples = MC_SAMPLES): OddsResult {
  if (hands.length < 2) throw new Error('need 2 hands');
  if (board.length > 5) throw new Error('bad board');
  const known = new Set<Card>([...board, ...hands.flatMap((h) => h.hole)]);
  if (known.size !== board.length + hands.length * 2) throw new Error('duplicate cards');
  const rest: Card[] = [];
  for (let c = 0; c < 52; c++) if (!known.has(c)) rest.push(c);
  const need = 5 - board.length;
  const wins = new Array(hands.length).fill(0);
  const ties = new Array(hands.length).fill(0);
  const share = new Array(hands.length).fill(0);
  let n = 0;
  const scoreBoard = (full: Card[]) => {
    let best = -1;
    let cnt = 0;
    const sc = hands.map((h) => score7([...h.hole, ...full]));
    for (const s of sc) {
      if (s > best) {
        best = s;
        cnt = 1;
      } else if (s === best) cnt++;
    }
    sc.forEach((s, i) => {
      if (s === best) {
        if (cnt === 1) wins[i]++;
        else ties[i]++;
        share[i] += 1 / cnt;
      }
    });
    n++;
  };
  const total = choose(rest.length, need);
  let method: 'exact' | 'montecarlo' = 'exact';
  if (total <= EXACT_LIMIT) {
    const idx = Array.from({ length: need }, (_, i) => i);
    if (need === 0) scoreBoard(board);
    else
      while (true) {
        scoreBoard([...board, ...idx.map((i) => rest[i])]);
        let k = need - 1;
        while (k >= 0 && idx[k] === rest.length - need + k) k--;
        if (k < 0) break;
        idx[k]++;
        for (let j = k + 1; j < need; j++) idx[j] = idx[j - 1] + 1;
      }
  } else {
    method = 'montecarlo';
    const rnd = xorshift(seed);
    const pool = rest.slice();
    for (let s = 0; s < samples; s++) {
      for (let i = 0; i < need; i++) {
        const j = i + Math.floor(rnd() * (pool.length - i));
        const t = pool[i];
        pool[i] = pool[j];
        pool[j] = t;
      }
      scoreBoard([...board, ...pool.slice(0, need)]);
    }
  }
  const precision = method === 'exact' ? 0 : Math.round(1.96 * Math.sqrt(0.25 / n) * 1000) / 10;
  return {
    method,
    samples: n,
    precision,
    players: hands.map((h, i) => ({ seat: h.seat, win: (wins[i] / n) * 100, tie: (ties[i] / n) * 100, equity: (share[i] / n) * 100 })),
  };
}
