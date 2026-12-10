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
import { fakeTable, resultTable, showdownAll } from './fake-table.ts';
import { openMocked } from './mock-ws.ts';
import { crowdedProblems, statusBadgeProblems, tagClearanceProblems } from './layout.ts';

// Every test makes its own contexts with browser.newContext (a mocked socket page each). Playwright only closes them when the worker
// ends, so ~60 open pages kept animating and starved the later tests (loop 2357, load 100). Close them after each test.
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close().catch(() => {})));
});

const SHOTS = process.env.SHOTS_DIR ?? join(process.cwd(), 'test-results/shots');
mkdirSync(SHOTS, { recursive: true });
const SIZES = [{ width: 1194, height: 834 }, { width: 390, height: 844 }];
const WIDE = 100_000; // the daily-chip cap, server/economy.ts:11 (ECONOMY.maxChipBalance): the widest bet pill a bounded balance can make

/** Every seat has the same wide bet, the pot pill shows their sum. bar = the hero is to act. */
function wideBets(n: number, bar: boolean) {
  const v = fakeTable(n, WIDE, bar) as any;
  for (const s of v.seats) s.committed = WIDE;
  v.hand.pot = v.hand.potTotal = WIDE * n;
  v.hand.currentBet = WIDE;
  if (bar) v.me.legal = { canCheck: false, canCall: false, callAmount: 0, canRaise: true, minRaiseTo: WIDE * 2, maxRaiseTo: WIDE * 2 };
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

// The slim ("tight") pill of a compact row is decided again on every layout pass: after a wide-bet hand, a small-bet hand must get the
// normal pill size back, and so must a table that is resized to the iPad size. Never sticky.
for (const how of ['small-bet hand', 'resize to iPad'] as const) {
  test(`bet-tight is not sticky: wide bets on the phone, then a ${how}, drops the slim pill`, async ({ browser }) => {
    const { page, show } = await openMocked(browser, false);
    await page.setViewportSize({ width: 390, height: 844 });
    const wide = wideBets(9, true);
    show(wide);
    await expect(page.locator('.bet:not(.bet-ghost)')).toHaveCount(9);
    await page.waitForTimeout(700);
    const slim = () => page.evaluate(() => [...document.querySelectorAll('.bet:not(.bet-ghost)')].map((e) => ({ cls: e.className, w: Math.round(e.getBoundingClientRect().width) })));
    const before = await slim();
    expect(before.some((b) => /bet-tight-\d/.test(b.cls)), 'wide bets on the phone use a slim pill').toBe(true);
    expect(await page.locator('.stage.bet-tight').count(), 'no stage-wide sticky class').toBe(0);

    if (how === 'small-bet hand') {
      const small = fakeTable(9, 20, true) as any;
      for (const s of small.seats) s.committed = 20;
      show(small);
    } else {
      await page.setViewportSize({ width: 1194, height: 834 });
    }
    await page.waitForTimeout(800);
    const after = await slim();
    expect(after.length).toBeGreaterThan(0);
    expect(after.filter((b) => /bet-tight-\d/.test(b.cls)), 'slim class removed').toEqual([]);
    // the normal pill: compare with a fresh page that only ever saw the small bet / the iPad size
    const fresh = await openMocked(browser, false);
    await fresh.page.setViewportSize(how === 'small-bet hand' ? { width: 390, height: 844 } : { width: 1194, height: 834 });
    const v = how === 'small-bet hand' ? (() => { const s = fakeTable(9, 20, true) as any; for (const x of s.seats) x.committed = 20; return s; })() : wide;
    fresh.show(v);
    await expect(fresh.page.locator('.bet:not(.bet-ghost)')).toHaveCount(9);
    await fresh.page.waitForTimeout(700);
    const normal = await fresh.page.evaluate(() => [...document.querySelectorAll('.bet:not(.bet-ghost)')].map((e) => Math.round(e.getBoundingClientRect().width)));
    expect(after.map((b) => b.w).sort((a, b) => a - b)).toEqual(normal.sort((a, b) => a - b));
    await fresh.page.close();
  });
}

// Paul r1: an all-in-only raise (minRaiseTo === maxRaiseTo, e.g. a short stack facing a call) used to print the same wide number three
// times under the slider. Now one label (the amount), centred, on one line, inside the bar; a real range keeps all three.
test('slider labels: all-in only shows one label; a real range shows min, amount and max', async ({ browser }) => {
  const { page, show } = await openMocked(browser, false);
  const only = WIDE * 2;
  for (const vp of SIZES) {
    await page.setViewportSize(vp);
    show(wideBets(9, true));
    await expect(page.getByTestId('raise-amount')).toHaveText(`${only.toLocaleString('en-US')} chips`);
    await expect(page.getByTestId('slider-min')).toHaveCount(0);
    await expect(page.getByTestId('slider-max')).toHaveCount(0);
    expect(await page.getByTestId('slider-labels').locator('span').count()).toBe(1);
    await expect(page.getByTestId('raise-slider')).toBeDisabled();
    const r = await page.getByTestId('raise-amount').evaluate((el) => {
      const b = el.getBoundingClientRect();
      const bar = document.querySelector('[data-testid="action-bar"]')!.getBoundingClientRect();
      return { lines: new Set([...el.getClientRects()].map((x) => Math.round(x.top))).size, l: b.left, r: b.right, bl: bar.left, br: bar.right };
    });
    expect(r.lines, `one line at ${vp.width}`).toBe(1);
    expect(r.l).toBeGreaterThanOrEqual(r.bl);
    expect(r.r).toBeLessThanOrEqual(r.br);
    await page.waitForTimeout(800); // let the bet layout settle after the new view, as the other crowded cases do
    expect(await crowdedProblems(page, `slider single`)).toEqual([]);
    await page.screenshot({ path: join(SHOTS, `39-slider-allin-only-${vp.width}x${vp.height}.png`) });
    // a real range: all three labels
    const ranged = wideBets(9, true);
    ranged.me.legal = { ...ranged.me.legal, minRaiseTo: 2000, maxRaiseTo: 50_000 };
    show(ranged);
    await expect(page.getByTestId('slider-min')).toHaveText('2,000 chips');
    await expect(page.getByTestId('slider-max')).toHaveText('50,000 chips');
    await expect(page.getByTestId('raise-slider')).toBeEnabled();
  }
  await page.close();
});

// Landscape (iPad 1194x834) only: on the phone the compact badge is a second row under the name by design (accepted earlier).
// Status badges (Paul r1 on pack 0532, non-blocking 7): every seat all-in, so every seat shows the ALL-IN badge. The badge must not touch
// its name tag (iPad dense seats: it sat on the top edge of the name pill) and its text must have >= 4.5:1 contrast on the pink badge.
for (const vp of [{ width: 1194, height: 834 }]) {
  for (const n of [2, 3, 6, 8, 9]) {
    test(`status badges: ${n} all-in seats, ${vp.width}x${vp.height}: ALL-IN badge clear of its name tag, text contrast >= 4.5:1`, async ({ browser }) => {
      const { page, show } = await openMocked(browser, false);
      await page.setViewportSize(vp);
      show(fakeTable(n, WIDE, true));
      await expect(page.locator('.tag-status.allin')).toHaveCount(n);
      await page.waitForTimeout(600);
      if (n === 9) await page.screenshot({ path: join(SHOTS, `40-allin-badges-${n}seats-${vp.width}x${vp.height}.png`) });
      const badges = await page.locator('.seat > .tag > .tag-status, .hero-tag > .tag > .tag-status').count();
      expect(badges, 'status badges checked').toBe(n);
      const p = [...(await statusBadgeProblems(page, `${n} all-in seats`)), ...(await crowdedProblems(page, `${n} all-in seats`))];
      console.log(`STATUS-BADGES ${n} all-in seats ${vp.width}x${vp.height}: ${badges} badges, ${p.length} problems`);
      expect(p, `status badges ${n} all-in seats ${vp.width}x${vp.height}`).toEqual([]);
    });
  }
}

// Gork's review of the polish 0920 shots (Dec 10), ENFORCED at both sizes: revealed cards never cover a face; an ALL-IN badge never
// overlaps any name tag (the hero's included); cards and badges keep TAG_CLEAR px from every name tag. States: showdown with the win-flash
// ring (every hand face up, two winners) and every seat all-in (every seat shows the ALL-IN badge).
for (const vp of SIZES) {
  for (const n of [2, 3, 6, 8, 9]) {
    test(`clearance: ${n} seats, ${vp.width}x${vp.height}: no card on a face, no badge or card on a name tag (showdown ring, all-in)`, async ({ browser }) => {
      const { page, show } = await openMocked(browser, false);
      await page.setViewportSize(vp);
      const problems: string[] = [];
      show(fakeTable(n, WIDE, true));
      await expect(page.locator('.tag-status.allin')).toHaveCount(n);
      await page.waitForTimeout(600);
      problems.push(...(await tagClearanceProblems(page, `${n} all-in seats`)));
      show(fakeTable(n, 0, false));
      await page.waitForTimeout(300);
      show(showdownAll(n));
      await expect(page.locator('.tag.neon').first()).toBeVisible();
      await page.waitForTimeout(1700); // the pulse (1.5 s) has ended: the ring is at rest
      problems.push(...(await tagClearanceProblems(page, `${n} seats showdown+ring`)));
      console.log(`CLEARANCE ${n} seats ${vp.width}x${vp.height}: ${problems.length} problems`);
      expect(problems, `clearance ${n} seats ${vp.width}x${vp.height}`).toEqual([]);
    });
  }
}
