import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { seedMessage, toHex, cardName, deriveDeckAsync, webCryptoHmac, fisherYates } from '../../shared/fairness.ts';
import { deckFor, commitOf, nodeHmac, newServerSeed } from '../../server/fair.ts';

// Loads every vector in tests/vectors/shuffle.json (Betty's vectors can be appended there).
const file = JSON.parse(readFileSync(new URL('../vectors/shuffle.json', import.meta.url), 'utf8'));
const vectors: any[] = file.vectors;

describe('known-seed shuffle vectors (tests/vectors/shuffle.json)', () => {
  it('has vectors', () => expect(vectors.length).toBeGreaterThanOrEqual(3));
  it.each(vectors.map((v) => [v.name, v]))('%s', async (_n, v) => {
    if (v.expectedCommit) expect(commitOf(v.serverSeed)).toBe(v.expectedCommit);
    const msg = seedMessage(v.tableId, v.handNumber, v.clientSeeds);
    if (v.expectedMessageHex) expect(toHex(msg)).toBe(v.expectedMessageHex);
    if (v.expectedBlock0Hex) {
      const b0 = nodeHmac(Uint8Array.from(Buffer.from(v.serverSeed, 'hex')), new Uint8Array([...msg, 0, 0, 0, 0]));
      expect(toHex(b0)).toBe(v.expectedBlock0Hex);
    }
    const server = deckFor(v.serverSeed, v.tableId, v.handNumber, v.clientSeeds).map(cardName);
    const browser = (await deriveDeckAsync(webCryptoHmac(globalThis.crypto.subtle), v.serverSeed, msg)).map(cardName);
    expect(server).toEqual(v.expectedDeck);
    expect(browser).toEqual(v.expectedDeck);
  });
});

describe('rejection sampling', () => {
  it('rejects values >= floor(2^32/(i+1))*(i+1) and redraws', () => {
    // i = 51 -> n = 52, limit = 4294967248. Feed one rejected value first.
    const seq = [4294967295, 4294967248, 5, ...Array(60).fill(0)];
    let k = 0;
    const d = fisherYates(() => seq[k++]);
    expect(k).toBe(53); // two rejections + 51 accepted draws
    expect(d[51]).toBe(5); // 5 mod 52 = 5 -> swapped into last position
  });
});

describe('uniformity of the seeded shuffle', () => {
  it('position x card counts pass chi-square (unit suite N = 52,000 decks; the 1M run is tools/uniformity.ts)', () => {
    const N = 52000;
    const counts = new Float64Array(52 * 52);
    for (let n = 0; n < N; n++) {
      const d = deckFor(newServerSeed(), 'UNIFORMTEST23456', n, []);
      for (let p = 0; p < 52; p++) counts[p * 52 + d[p]]++;
    }
    const exp = N / 52;
    let chi = 0;
    for (const c of counts) chi += (c - exp) ** 2 / exp;
    // df = 51*51 = 2601; mean 2601, sd ~ 72. Accept within ~5 sd.
    expect(chi).toBeGreaterThan(2601 - 360);
    expect(chi).toBeLessThan(2601 + 360);
  }, 60000);
});
