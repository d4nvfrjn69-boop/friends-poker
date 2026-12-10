// Chip slide, deterministic: the table view is faked over a mocked WebSocket (page.routeWebSocket), like pot-bets.spec.ts.
// A view with bets on the table is followed by the next street (every bet gone, same hand, same pot). Expected: ghost copies of
// the bet pills start exactly where the live pills were, slide to the centre of the pot pill and are removed; the pot amount grows
// only when they arrive; no pill is left over. With prefers-reduced-motion there is no ghost and the pot updates at once.
// The slide is paused by an in-page MutationObserver the moment the first ghost appears, so the assertions never race the 380 ms.
import { test, expect, type Page, type Browser } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fakeTable } from './fake-table.ts';

const SHOTS = process.env.SHOTS_DIR ?? join(process.cwd(), 'test-results/shots');
mkdirSync(SHOTS, { recursive: true });
const IPAD = { width: 1194, height: 834 };
const PHONE = { width: 390, height: 844 };
const CASES = [
  { n: 2, bet: 1200, label: 'headsup' },
  { n: 6, bet: 3000, label: '6handed' },
  { n: 9, bet: 5000, label: '9handed' },
];

type R = { x: number; y: number; w: number; h: number };
const center = (r: R) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

async function openMocked(browser: Browser, reducedMotion: boolean) {
  const ctx = await browser.newContext({ viewport: IPAD, deviceScaleFactor: 1, reducedMotion: reducedMotion ? 'reduce' : 'no-preference' });
  await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
  const page = await ctx.newPage();
  let current: unknown = null;
  let sock: { send: (m: string) => void } | null = null;
  const show = (table: unknown) => { current = table; sock?.send(JSON.stringify({ t: 'table', table })); };
  await page.routeWebSocket(/\/ws$/, (ws) => {
    sock = ws;
    ws.onMessage((raw) => {
      const m = JSON.parse(String(raw));
      if (m.t === 'hello') {
        ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } }));
        if (current) show(current);
      } else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' }));
    });
  });
  await page.goto('/t/ABCDEFGHIJKLMNOP');
  return { page, show };
}

const rects = (page: Page, sel: string) =>
  page.evaluate((q) => [...document.querySelectorAll(q)].map((e) => { const r = e.getBoundingClientRect(); return { id: (e as HTMLElement).dataset.testid ?? '', x: r.left, y: r.top, w: r.width, h: r.height }; }), sel);
const potText = (page: Page) => page.locator('.pill.pot').first().innerText().then((s) => s.replace(/\s+/g, ' ').trim());
// Armed before the second view is sent: counts ghosts and pauses their animations at once (before the first frame is painted).
const arm = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __ghostsSeen: number; __anims: Animation[] };
    w.__ghostsSeen = 0;
    w.__anims = [];
    new MutationObserver(() => {
      document.querySelectorAll('.bet-ghost').forEach((el) => {
        for (const a of el.getAnimations()) if (!w.__anims.includes(a)) { a.pause(); w.__anims.push(a); }
      });
      w.__ghostsSeen = Math.max(w.__ghostsSeen, document.querySelectorAll('.bet-ghost').length);
    }).observe(document.body, { childList: true, subtree: true, attributes: true });
  });

for (const c of CASES) {
  for (const vp of [IPAD, PHONE]) {
    test(`chip slide: ${c.n} seats, ${vp.width}x${vp.height}: ghosts start on the bet pills, end in the pot pill, nothing left over`, async ({ browser }) => {
      const { page, show } = await openMocked(browser, false);
      await page.setViewportSize(vp);
      show(fakeTable(c.n, c.bet, true));
      await expect(page.locator('.bet:not(.bet-ghost)')).toHaveCount(c.n);
      await page.waitForTimeout(500); // the pills' own deal-in animation is .3 s
      const before = await rects(page, '.bet');
      const potBefore = await potText(page);
      await arm(page);

      show(fakeTable(c.n, c.bet, true, true)); // the betting round ends: every bet is gone from the view
      await expect.poll(() => page.evaluate(() => (window as unknown as { __ghostsSeen: number }).__ghostsSeen)).toBe(c.n);

      // start: paused at t=0, each ghost sits exactly on the bet pill it replaces; the live pills are gone; the pot has not grown yet
      const start = await rects(page, '.bet-ghost');
      expect(start.length).toBe(c.n);
      for (const g of start) {
        const b = before.find((x) => x.id === g.id.replace('bet-ghost-', 'bet-'))!;
        expect(b, `ghost ${g.id} replaces a bet pill`).toBeTruthy();
        expect(Math.abs(g.x - b.x) + Math.abs(g.y - b.y) + Math.abs(g.w - b.w) + Math.abs(g.h - b.h), `${g.id} starts on its bet pill`).toBeLessThan(1);
      }
      expect(await page.locator('.bet:not(.bet-ghost)').count(), 'no live bet pill during the slide').toBe(0);
      expect(await potText(page), 'pot amount unchanged while the chips are still sliding').toBe(potBefore);
      expect(await page.evaluate(() => getComputedStyle(document.querySelector('.bet-ghost')!).pointerEvents), 'ghosts never take taps').toBe('none');
      expect(await page.getByTestId('action-bar').isVisible(), 'the action bar is not held up').toBe(true);

      // middle: strictly between the start and the pot pill, screenshot
      const pot = (await rects(page, '.pill.pot'))[0];
      const mid = await page.evaluate(() => {
        const w = window as unknown as { __anims: Animation[] };
        for (const a of w.__anims) a.currentTime = 190;
        return [...document.querySelectorAll('.bet-ghost')].map((e) => { const r = e.getBoundingClientRect(); return { id: (e as HTMLElement).dataset.testid ?? '', x: r.left, y: r.top, w: r.width, h: r.height }; });
      });
      for (const g of mid) {
        const s0 = center(start.find((x) => x.id === g.id)!), m = center(g), p = center(pot);
        const total = Math.hypot(p.x - s0.x, p.y - s0.y);
        const done = Math.hypot(m.x - s0.x, m.y - s0.y);
        expect(done, `${g.id} is part of the way to the pot at 190 ms`).toBeGreaterThan(total * 0.1);
        expect(done, `${g.id} has not arrived at 190 ms`).toBeLessThan(total * 0.95);
      }
      await page.screenshot({ path: join(SHOTS, `36-chip-slide-mid-${c.label}-${vp.width}x${vp.height}.png`) });

      // end: at 380 ms every ghost is centred on the pot pill; then it is removed and the pot shows the new amount
      const end = await page.evaluate(() => {
        const w = window as unknown as { __anims: Animation[] };
        for (const a of w.__anims) a.currentTime = 380;
        return [...document.querySelectorAll('.bet-ghost')].map((e) => { const r = e.getBoundingClientRect(); return { id: (e as HTMLElement).dataset.testid ?? '', x: r.left, y: r.top, w: r.width, h: r.height }; });
      });
      for (const g of end) {
        const e = center(g), p = center(pot);
        expect(Math.hypot(e.x - p.x, e.y - p.y), `${g.id} ends at the centre of the pot pill`).toBeLessThan(1.5);
      }
      await page.evaluate(() => { const w = window as unknown as { __anims: Animation[] }; for (const a of w.__anims) a.finish(); });
      await expect(page.locator('.bet-ghost')).toHaveCount(0);
      await expect(page.locator('.bet')).toHaveCount(0);
      const total = fakeTable(c.n, c.bet, true).hand.potTotal;
      await expect(page.locator('.pill.pot').first()).toContainText(total.toLocaleString('en-US'));
      expect(await potText(page)).not.toBe(potBefore);
      expect(await page.locator('.slide-ghosts > *').count(), 'no leftover ghost element').toBe(0);
    });
  }
}

test('chip slide: with prefers-reduced-motion there is no slide, the pot updates at once and nothing is left over', async ({ browser }) => {
  const { page, show } = await openMocked(browser, true);
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  show(fakeTable(6, 3000, true));
  await expect(page.locator('.bet')).toHaveCount(6);
  const potBefore = await potText(page);
  await arm(page);
  show(fakeTable(6, 3000, true, true));
  await expect(page.locator('.bet')).toHaveCount(0);
  await expect(page.locator('.pill.pot').first()).toContainText(fakeTable(6, 3000, true).hand.potTotal.toLocaleString('en-US'));
  expect(await potText(page)).not.toBe(potBefore);
  await page.waitForTimeout(700); // longer than the slide
  expect(await page.evaluate(() => (window as unknown as { __ghostsSeen: number }).__ghostsSeen), 'a ghost never appeared').toBe(0);
  expect(await page.locator('.bet-ghost').count()).toBe(0);
});
