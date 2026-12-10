// Dealer button (DPSE-36b), deterministic over a mocked WebSocket: the D on a seat that FOLDED (no hole cards drawn) must sit in the same
// place relative to its name tag as on any other seat, so it does not land on the neighbour's avatar (iPad) or on the board (phone).
// Every folded seat takes the button in turn, at 6 and 9 seats, at 1194x834 and 390x844, in two moments: the hand is still going (everyone
// but two seats folded) and the hand just ended in a fold-win. For each: the strict layout checks, the D-vs-avatar/hole-card/won-pill check
// (checkShowdownBadges) and the D-fully-on-screen check (checkBadgesOnScreen). All problems are collected and listed together.
import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fakeTable, customTable, resultTable } from './fake-table.ts';
import { openMocked } from './mock-ws.ts';
import { checkLayout, checkShowdownBadges, checkBadgesOnScreen } from './layout.ts';

// Every test makes its own contexts with browser.newContext (a mocked socket page each). Playwright only closes them when the worker
// ends, so ~60 open pages kept animating and starved the later tests (loop 2357, load 100). Close them after each test.
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close().catch(() => {})));
});

const SHOTS = process.env.SHOTS_DIR ?? join(process.cwd(), 'test-results/shots');
mkdirSync(SHOTS, { recursive: true });
const SIZES = [{ width: 1194, height: 834 }, { width: 390, height: 844 }];

/** Hand still going: seat 0 (hero) and seat 1 are in, everyone else folded. */
function liveFoldedTable(n: number, button: number) {
  const v = customTable(Array(n).fill(0), Array.from({ length: n - 2 }, (_, i) => i + 2)) as any;
  v.button = button;
  for (const x of v.seats) if (x.folded) { x.hasCards = false; x.cards = null; } // a folded seat shows no hole cards
  return v;
}

for (const vp of SIZES) {
  for (const n of [6, 9]) {
    for (const moment of ['live', 'fold-win'] as const) {
      test(`dealer button on a folded seat: ${n} seats, ${moment}, ${vp.width}x${vp.height}: never on a neighbour's avatar, cards or the board, always on screen`, async ({ browser }) => {
        const { page, show } = await openMocked(browser, false);
        await page.setViewportSize(vp);
        show(fakeTable(n, 0, false));
        await expect(page.locator('.table-screen')).toBeVisible();
        await expect(page.locator(vp.width < vp.height ? '.table-screen.portrait' : '.table-screen.landscape')).toBeVisible(); // the layout has followed the resize
        const problems: string[] = [];
        const folded = moment === 'live' ? Array.from({ length: n - 2 }, (_, i) => i + 2) : Array.from({ length: n - 1 }, (_, i) => i + 1);
        for (const f of folded) {
          show(moment === 'live' ? liveFoldedTable(n, f) : resultTable(n, 'fold', f));
          await page.waitForTimeout(350); // deal-in animations
          const state = `dealer on folded seat ${f} (${moment}, ${n} seats)`;
          expect(await page.locator('.dealer-btn').count(), `${state}: one D`).toBe(1);
          for (const check of [
            // the full layout check is for the 6-seat table; the 9-seat fixture has other overlaps that are not about the D (a name tag over the
            // hero's cards on the phone, tags over each other), so there only the two dealer checks run, strict
            ...(n === 6 ? [() => checkLayout(page, state, vp)] : []),
            () => checkShowdownBadges(page, state),
            () => checkBadgesOnScreen(page, state),
          ]) {
            try { await check(); } catch (e) { problems.push(String((e as Error).message).split('\n').filter((l) => /<->|cut off|overlap|\//.test(l) && !/^\s+at /.test(l)).slice(0, 4).join(' | ') || `${state}: failed`); }
          }
        }
        await page.screenshot({ path: join(SHOTS, `38-dealer-folded-${n}seats-${moment}-${vp.width}x${vp.height}.png`) }); // the last folded seat that holds the button
        expect(problems, 'dealer button problems').toEqual([]);
      });
    }
  }
}
