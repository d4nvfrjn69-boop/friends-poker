// Crowded tables (DPSE-37), deterministic over a mocked WebSocket. STRICT layout check (crowdedProblems, no px slack): at 2, 3, 6 and 9
// seats, at 1194x834 and 390x844, in these states:
//  - wide bets: every seat has a 5-digit bet in front of it (88,888), with the action bar up and without it
//  - showdown: every seat's cards are face up, the button is on a seat, two seats won (+88,888 pills), the win-flash ring is on
//  - chip slide: the first frame of the slide (the ghosts sit where the bet pills were), with the action bar up and without it
// Every bet pill must be readable and clear of every portrait, name tag, card, dealer D and the pot; no two name tags may touch; everything
// is on screen. All problems of a case are listed together, with a count per case.
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fakeTable, resultTable } from './fake-table.ts';
import { openMocked } from './mock-ws.ts';
import { crowdedProblems } from './layout.ts';

const SHOTS = process.env.SHOTS_DIR ?? join(process.cwd(), 'test-results/shots');
mkdirSync(SHOTS, { recursive: true });
const SIZES = [{ width: 1194, height: 834 }, { width: 390, height: 844 }];
const WIDE = 88888;

/** Every seat has the same wide bet, the pot pill shows their sum. bar = the hero is to act. */
function wideBets(n: number, bar: boolean) {
  const v = fakeTable(n, WIDE, bar) as any;
  for (const s of v.seats) s.committed = WIDE;
  v.hand.pot = v.hand.potTotal = WIDE * n;
  v.hand.currentBet = WIDE;
  if (bar) v.me.legal = { canCheck: false, canCall: false, callAmount: 0, canRaise: true, minRaiseTo: WIDE * 2, maxRaiseTo: WIDE * 2 };
  return v;
}

/** A finished showdown with every seat's cards face up, the hero and one opponent splitting a wide pot. */
function showdownAll(n: number) {
  const v = resultTable(n, 'split') as any;
  const hands = [['2c', '3d'], ['4c', '5d'], ['6c', '8d'], ['9c', '9d'], ['Ac', 'Ad'], ['Kc', 'Kd'], ['Qc', 'Qd'], ['Jc', 'Jd'], ['7h', '8h']];
  v.seats.forEach((s: any, i: number) => {
    if (s.won > 0) s.won = 88888;
    if (i !== 0 && !s.cards) { s.folded = false; s.inHand = true; s.hasCards = true; s.cards = hands[i % hands.length]; }
  });
  v.hand.potTotal = 177776;
  return v;
}

const arm = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __anims: Animation[]; __ghosts: number };
    w.__anims = []; w.__ghosts = 0;
    new MutationObserver(() => {
      document.querySelectorAll('.bet-ghost').forEach((el) => { for (const a of el.getAnimations()) if (!w.__anims.includes(a)) { a.pause(); w.__anims.push(a); } });
      w.__ghosts = Math.max(w.__ghosts, document.querySelectorAll('.bet-ghost').length);
    }).observe(document.body, { childList: true, subtree: true, attributes: true });
  });

for (const vp of SIZES) {
  for (const n of [2, 3, 6, 9]) {
    test(`crowded table: ${n} seats, ${vp.width}x${vp.height}: wide bets, showdown with the win-flash ring, chip-slide start: strict layout`, async ({ browser }) => {
      const { page, show } = await openMocked(browser, false);
      await page.setViewportSize(vp);
      const problems: string[] = [];
      const counts: string[] = [];
      const run = async (state: string, shot?: string) => {
        // every pill that should be there is really shown (the layout check skips hidden elements)
        const shown = await page.evaluate(() => [...document.querySelectorAll('.bet')].filter((e) => getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().width > 0).length);
        const want = await page.locator('.bet').count();
        if (shown !== want) problems.push(`${n} seats ${state} ${vp.width}x${vp.height}: ${want - shown} bet pill(s) not shown`);
        const p = await crowdedProblems(page, `${n} seats ${state}`);
        if (shot) await page.screenshot({ path: join(SHOTS, `39-crowded-${n}seats-${shot}-${vp.width}x${vp.height}.png`) });
        counts.push(`${state}: ${p.length}`);
        problems.push(...p);
      };

      for (const bar of [true, false]) {
        show(wideBets(n, bar));
        await expect(page.locator('.bet:not(.bet-ghost)')).toHaveCount(n);
        await page.waitForTimeout(600); // the pills' deal-in animation is .3 s
        await run(bar ? 'wide-bets+bar' : 'wide-bets', bar ? 'bets' : undefined);
        // the first frame of the chip slide: the next street arrives, the ghosts are paused where the pills were
        await arm(page);
        const next = fakeTable(n, WIDE, bar, 'street') as any;
        next.hand.pot = next.hand.potTotal = WIDE * n;
        show(next);
        await expect.poll(() => page.evaluate(() => (window as unknown as { __ghosts: number }).__ghosts)).toBe(n);
        await page.evaluate(() => { for (const a of (window as unknown as { __anims: Animation[] }).__anims) a.currentTime = 0; });
        await run(bar ? 'slide-start+bar' : 'slide-start');
        // let the slide end (finish the paused animations) before the next state
        await page.evaluate(() => { for (const a of (window as unknown as { __anims: Animation[] }).__anims) { try { a.finish(); } catch { /* gone */ } } });
        await expect(page.locator('.bet-ghost')).toHaveCount(0);
      }

      show(fakeTable(n, 0, false)); // a live change first, so the result arrives with the pulse
      await page.waitForTimeout(300);
      show(showdownAll(n));
      await expect(page.locator('.tag.neon').first()).toBeVisible();
      await page.waitForTimeout(500);
      await run('showdown+ring', 'showdown');

      console.log(`CROWDED ${n} seats ${vp.width}x${vp.height} problems per state: ${counts.join(', ')} (total ${problems.length})`);
      expect(problems, `crowded table ${n} seats ${vp.width}x${vp.height}`).toEqual([]);
    });
  }
}
