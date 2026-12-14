import { Card, parseCards, freshDeck } from '../../server/engine/cards.ts';

/**
 * Build a deck so that players (listed in deal order, i.e. starting left of the button)
 * get the given hole cards and the board comes out as given. Burns are filler cards.
 */
export function stackDeck(holes: string[], board = ''): Card[] {
  const hs = holes.map(parseCards);
  const b = parseCards(board);
  const used = new Set<Card>([...hs.flat(), ...b]);
  const filler = freshDeck().filter((c) => !used.has(c));
  const deck: Card[] = [];
  for (let r = 0; r < 2; r++) for (const h of hs) deck.push(h[r]);
  const take = () => filler.shift()!;
  const boardCards = b.length ? b : [take(), take(), take(), take(), take()];
  deck.push(take(), boardCards[0], boardCards[1], boardCards[2], take(), boardCards[3], take(), boardCards[4]);
  deck.push(...filler);
  if (deck.length !== 52 || new Set(deck).size !== 52) throw new Error('stackDeck bug');
  return deck;
}

/** Deterministic PRNG for property tests (NOT used by the server). */
export function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
