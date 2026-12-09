import { Card, rankOf, suitOf } from './cards.ts';

export const CATEGORY_KEYS = [
  'highCard', 'pair', 'twoPair', 'trips', 'straight', 'flush', 'fullHouse', 'quads', 'straightFlush', 'royalFlush',
] as const;
export type CategoryKey = (typeof CATEGORY_KEYS)[number];

export interface HandValue {
  score: number; // higher is better; equal scores tie
  category: number; // 0..8
  key: CategoryKey;
  best: Card[]; // the five cards making the hand
}

function pack(cat: number, ranks: number[]): number {
  let s = cat;
  for (let i = 0; i < 5; i++) s = s * 16 + (ranks[i] ?? 0);
  return s;
}

/** Evaluate exactly five cards. */
export function eval5(cards: Card[]): { score: number; category: number } {
  if (cards.length !== 5) throw new Error('eval5 needs 5 cards');
  const ranks = cards.map(rankOf).sort((a, b) => b - a);
  const flush = cards.every((c) => suitOf(c) === suitOf(cards[0]));
  const uniq = [...new Set(ranks)];
  let straightHigh = -1;
  if (uniq.length === 5) {
    if (ranks[0] - ranks[4] === 4) straightHigh = ranks[0];
    else if (ranks[0] === 12 && ranks[1] === 3 && ranks[4] === 0) straightHigh = 3; // wheel A-2-3-4-5
  }
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  // groups sorted by count desc then rank desc
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const order = groups.map((g) => g[0]);
  if (straightHigh >= 0 && flush) return { score: pack(8, [straightHigh]), category: 8 };
  if (groups[0][1] === 4) return { score: pack(7, order), category: 7 };
  if (groups[0][1] === 3 && groups[1][1] === 2) return { score: pack(6, order), category: 6 };
  if (flush) return { score: pack(5, ranks), category: 5 };
  if (straightHigh >= 0) return { score: pack(4, [straightHigh]), category: 4 };
  if (groups[0][1] === 3) return { score: pack(3, order), category: 3 };
  if (groups[0][1] === 2 && groups[1][1] === 2) return { score: pack(2, order), category: 2 };
  if (groups[0][1] === 2) return { score: pack(1, order), category: 1 };
  return { score: pack(0, ranks), category: 0 };
}

/** Best five-card hand from 5..7 cards. */
export function evaluate(cards: Card[]): HandValue {
  if (cards.length < 5 || cards.length > 7) throw new Error('evaluate needs 5-7 cards');
  if (new Set(cards).size !== cards.length) throw new Error('duplicate cards');
  let best: { score: number; category: number } | null = null;
  let bestCards: Card[] = [];
  const n = cards.length;
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      for (let c = b + 1; c < n; c++)
        for (let d = c + 1; d < n; d++)
          for (let e = d + 1; e < n; e++) {
            const five = [cards[a], cards[b], cards[c], cards[d], cards[e]];
            const v = eval5(five);
            if (!best || v.score > best.score) {
              best = v;
              bestCards = five;
            }
          }
  const cat = best!.category;
  const isRoyal = cat === 8 && Math.floor(best!.score / 16 ** 4) % 16 === 12;
  return { score: best!.score, category: cat, key: isRoyal ? 'royalFlush' : CATEGORY_KEYS[cat], best: bestCards };
}
