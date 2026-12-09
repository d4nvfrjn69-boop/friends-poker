// Cards are integers 0..51. rank = c >> 2 (0 = deuce .. 12 = ace), suit = c & 3.
import { randomInt } from 'node:crypto';

export type Card = number;
export const RANK_CHARS = '23456789TJQKA';
export const SUIT_CHARS = 'cdhs';

export const rankOf = (c: Card): number => c >> 2;
export const suitOf = (c: Card): number => c & 3;

export function cardToString(c: Card): string {
  return RANK_CHARS[rankOf(c)] + SUIT_CHARS[suitOf(c)];
}

export function parseCard(s: string): Card {
  if (typeof s !== 'string' || s.length !== 2) throw new Error('bad card ' + s);
  const r = RANK_CHARS.indexOf(s[0].toUpperCase());
  const su = SUIT_CHARS.indexOf(s[1].toLowerCase());
  if (r < 0 || su < 0) throw new Error('bad card ' + s);
  return (r << 2) | su;
}

export const parseCards = (s: string): Card[] => s.trim().split(/\s+/).filter(Boolean).map(parseCard);

export function freshDeck(): Card[] {
  return Array.from({ length: 52 }, (_, i) => i);
}

/** Random integer source: returns an integer in [0, maxExclusive). */
export type RandInt = (maxExclusive: number) => number;

/** Cryptographically secure source (node:crypto randomInt). */
export const secureRandInt: RandInt = (max) => randomInt(max);

/** Fisher-Yates shuffle (in place copy). Uses a CSPRNG by default. */
export function shuffle(cards: Card[], rand: RandInt = secureRandInt): Card[] {
  const a = cards.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    if (!Number.isInteger(j) || j < 0 || j > i) throw new Error('rand out of range');
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

export const shuffledDeck = (rand: RandInt = secureRandInt): Card[] => shuffle(freshDeck(), rand);
