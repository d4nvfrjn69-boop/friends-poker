// Long uniformity run for the seeded shuffle: N decks (default 1,000,000), position x card
// chi-square (df = 2601). Usage: npx tsx tools/uniformity.ts [N]
import { deckFor, newServerSeed } from '../server/fair.ts';
const N = Number(process.argv[2] ?? 1000000);
const counts = new Float64Array(52 * 52);
const t0 = Date.now();
for (let n = 0; n < N; n++) {
  const d = deckFor(newServerSeed(), 'UNIFORMTEST23456', n, [{ seat: 0, seed: (n % 256).toString(16).padStart(2, '0').repeat(16) }]);
  for (let p = 0; p < 52; p++) counts[p * 52 + d[p]]++;
}
const exp = N / 52;
let chi = 0;
let maxDev = 0;
for (const c of counts) {
  chi += (c - exp) ** 2 / exp;
  maxDev = Math.max(maxDev, Math.abs(c - exp) / exp);
}
const z = (chi - 2601) / Math.sqrt(2 * 2601);
console.log(JSON.stringify({ N, chiSquare: Math.round(chi * 10) / 10, df: 2601, z: Math.round(z * 100) / 100, maxCellDeviationPct: Math.round(maxDev * 10000) / 100, pass: Math.abs(z) < 4, seconds: (Date.now() - t0) / 1000 }));
