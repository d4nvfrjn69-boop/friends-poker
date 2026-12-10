// Winner banner amount = the server's award per winner (Gork / Woody review of pack 0037, shot 39-crowded-9seats-showdown-1194x834:
// banner "Ace wins 1,200 / Player4 wins 1,200" while the pot was 177,776 and each winner had +88,888).
// Cause: the mocked-socket fixture (crowded.spec showdownAll) raised the pot and the won pills but left result.pots at 2,400.
// The app also split a pot evenly (floor(amount / winners)), which is 1 chip off when an odd chip goes to one winner; the server now
// sends each pot's shares and the banner uses them.
import { test, expect } from '@playwright/test';
import { resultTable } from './fake-table.ts';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tagClearanceProblems } from './layout.ts';

const SHOTS = process.env.SHOTS_DIR ?? join(process.cwd(), 'test-results/shots');
mkdirSync(SHOTS, { recursive: true });
import { openMocked } from './mock-ws.ts';

test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close().catch(() => {})));
});

const fmt = (n: number) => n.toLocaleString('en-US');

/** A finished hand with one pot. awards: seat -> chips that winner got from that pot. */
function finished(n: number, kind: 'hero' | 'opp' | 'split', pot: number, awards: Record<number, number>) {
  const v = resultTable(n, kind) as any;
  v.hand.potTotal = pot;
  v.result.pots = [{ ...v.result.pots[0], amount: pot, shares: awards }];
  for (const s of v.seats) s.won = awards[s.seat] ?? 0;
  return v;
}

const cases: { name: string; n: number; kind: 'hero' | 'opp' | 'split'; pot: number; awards: Record<number, number> }[] = [
  { name: 'split, big pot (the shot: 177,776)', n: 9, kind: 'split', pot: 177776, awards: { 0: 88888, 3: 88888 } },
  { name: 'split, odd chip (1,001 -> 501 + 500)', n: 3, kind: 'split', pot: 1001, awards: { 0: 501, 1: 500 } },
  { name: 'single winner, hero, big pot', n: 6, kind: 'hero', pot: 900_000, awards: { 0: 900_000 } },
  { name: 'single winner, opponent', n: 6, kind: 'opp', pot: 2400, awards: { 3: 2400 } },
];

for (const c of cases)
  for (const vp of [{ width: 1194, height: 834 }, { width: 390, height: 844 }])
    test(`winner banner: ${c.name}, ${vp.width}x${vp.height}`, async ({ browser }) => {
      const { page, show } = await openMocked(browser, false);
      await page.setViewportSize(vp);
      const v = finished(c.n, c.kind, c.pot, c.awards);
      show(v);
      const banner = page.getByTestId('result');
      await expect(banner).toBeVisible();
      const text = (await banner.innerText()).replace(/\s+/g, ' ');
      for (const [seat, amount] of Object.entries(c.awards)) {
        const name = v.seats[Number(seat)].name;
        expect(text, `banner "${text}" must say ${name} wins ${fmt(amount)}`).toContain(`${name} wins ${fmt(amount)}`);
      }
      // no other amount: the numbers in the banner are exactly the awards
      const nums = [...text.matchAll(/wins ([\d,]+)/g)].map((m) => m[1]);
      expect(nums.sort()).toEqual(Object.values(c.awards).map(fmt).sort());
      // Gork (Dec 10): a screenshot of the odd-chip split with the banner, at both sizes; the clearance rules hold on it too
      if (c.pot === 1001) {
        await page.waitForTimeout(1700);
        await page.screenshot({ path: join(SHOTS, `41-odd-chip-split-banner-${vp.width}x${vp.height}.png`) });
        expect(await tagClearanceProblems(page, 'odd-chip split'), 'clearance on the odd-chip split').toEqual([]);
      }
    });
