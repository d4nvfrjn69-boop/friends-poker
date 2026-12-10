// Neon win flash, deterministic: the table view is faked over a mocked WebSocket (page.routeWebSocket), like chipslide.spec.ts.
// A finished hand (result showing) makes the winning seat tag(s) and the winning SHOWN cards (the winners' best five that are face
// up: their own hole cards and the board) pulse once and then stay as a static ring. Fold-win: only the seat glows. Split pot: every
// winner glows. Nothing that is not face up ever glows. The pulse is paused by an in-page MutationObserver the moment it starts, so
// the assertions never race the 1.5 s. Reduced motion: no pulse, the same ring is simply there.
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { resultTable } from './fake-table.ts';
import { openMocked } from './mock-ws.ts';
import { checkLayout, checkShowdownBadges, checkHeroWonPill } from './layout.ts';

const SHOTS = process.env.SHOTS_DIR ?? join(process.cwd(), 'test-results/shots');
mkdirSync(SHOTS, { recursive: true });
const IPAD = { width: 1194, height: 834 };
const PHONE = { width: 390, height: 844 };

type Kind = 'hero' | 'opp' | 'split' | 'fold';
const sorted = (a: string[]) => [...a].sort();
function expected(n: number, kind: Kind) {
  const opp = n === 2 ? 1 : 3;
  switch (kind) {
    case 'hero': return { seats: [0], cards: ['As', 'Kd', 'Th', 'Js', 'Qs'] };
    case 'opp': return { seats: [opp], cards: ['Ah', 'Kh', 'Th', 'Js', 'Qs'] };
    case 'split': return { seats: [0, opp], cards: ['Ah', 'Kd', 'Qs', 'Jc', 'Ts'] }; // the board plays: the five board cards, no hole card
    case 'fold': return { seats: [0], cards: [] as string[] }; // fold-win: the seat only, no card
  }
}

const arm = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __neon: Animation[] };
    w.__neon = [];
    new MutationObserver(() => {
      for (const a of document.getAnimations()) if ((a as CSSAnimation).animationName === 'neon-pulse' && !w.__neon.includes(a)) { a.pause(); w.__neon.push(a); }
    }).observe(document.body, { childList: true, subtree: true, attributes: true });
  });

/** Boxes of everything the flash must not move or cover. */
const layoutBoxes = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.tag, .card, .won-pill, .dealer-btn, [data-testid="action-bar"], .hero-tag, .pill.pot')].map((e, i) => {
      const r = e.getBoundingClientRect();
      return `${i}:${(e as HTMLElement).dataset.testid ?? e.className}:${r.left.toFixed(1)},${r.top.toFixed(1)},${r.width.toFixed(1)},${r.height.toFixed(1)}`;
    }),
  );

async function shown(page: Page) {
  const seats = await page.evaluate(() => [...document.querySelectorAll('.tag.neon')].map((e) => Number(((e as HTMLElement).dataset.testid ?? '').replace('seat-', ''))));
  const cards = await page.evaluate(() => [...document.querySelectorAll('.card.neon')].map((e) => (e as HTMLElement).dataset.card ?? 'NO-FACE'));
  return { seats: seats.sort(), cards: sorted(cards) };
}

const CASES: { n: number; kind: Kind; label: string }[] = [
  { n: 2, kind: 'hero', label: 'headsup-win' },
  { n: 6, kind: 'opp', label: '6handed-opp-wins' },
  { n: 6, kind: 'split', label: '6handed-split' },
  { n: 2, kind: 'fold', label: 'headsup-fold-win' },
];

for (const vp of [IPAD, PHONE]) {
  for (const c of CASES) {
    test(`neon win flash: ${c.label}, ${vp.width}x${vp.height}: the winners glow once (1.5 s, under 3 Hz), nothing else, nothing moves`, async ({ browser }) => {
      const { page, show } = await openMocked(browser, false);
      await page.setViewportSize(vp);
      await arm(page);
      show(resultTable(c.n, c.kind));
      const want = expected(c.n, c.kind);
      await expect(page.locator('.tag.neon')).toHaveCount(want.seats.length);

      // who glows: exactly the winners' seats and exactly the winners' shown best cards (never a mucked / unshown / losing card)
      const got = await shown(page);
      expect(got.seats, 'winning seats').toEqual([...want.seats].sort());
      expect(got.cards, 'winning cards').toEqual(sorted(want.cards));
      expect(await page.locator('.card.neon.back').count(), 'no face-down card glows').toBe(0);
      if (c.kind === 'fold') expect(await page.locator('.card.neon').count(), 'fold-win: no card is highlighted').toBe(0);

      // the pulse: one animation per glowing element, 1.2-1.8 s, played once, paused at its start by the observer
      const info = await page.evaluate(() => {
        const w = window as unknown as { __neon: Animation[] };
        const rule = [...document.styleSheets].flatMap((s) => [...s.cssRules]).find((r) => r instanceof CSSKeyframesRule && r.name === 'neon-pulse') as CSSKeyframesRule;
        const frames = [...rule.cssRules].map((r) => ({ off: parseFloat((r as CSSKeyframeRule).keyText) / 100, op: parseFloat((r as CSSKeyframeRule).style.opacity) }));
        const t = w.__neon[0]?.effect?.getComputedTiming();
        return { count: w.__neon.length, duration: Number(t?.duration), iterations: t?.iterations, frames };
      });
      expect(info.count, 'one pulse per glowing seat tag / card').toBe(want.seats.length + want.cards.length);
      expect(info.duration, 'pulse length in ms').toBeGreaterThanOrEqual(1200);
      expect(info.duration).toBeLessThanOrEqual(1800);
      expect(info.iterations, 'plays once, not an endless loop').toBe(1);
      const peaks = info.frames.filter((f) => f.op >= 0.9).map((f) => f.off * info.duration);
      expect(peaks.length, 'the pulse peaks twice').toBe(2);
      for (let i = 1; i < peaks.length; i++) expect(peaks[i] - peaks[i - 1], 'peak to peak, ms (3 Hz = 333 ms)').toBeGreaterThanOrEqual(500);

      // nothing moves or gets covered: every box (tags, cards, won pill, D, pot, action bar if any) is identical at the start, mid and end
      await page.waitForTimeout(700); // the cards' own deal-in is .35 s; the paused pulse does not advance
      const b0 = await layoutBoxes(page);
      await page.evaluate(() => { for (const a of (window as unknown as { __neon: Animation[] }).__neon) a.currentTime = 255; });
      const mid = await page.evaluate(() => Number(getComputedStyle(document.querySelector('.tag.neon')!, '::after').opacity));
      expect(mid, 'mid-pulse the ring is at its peak').toBeGreaterThan(0.9);
      expect(await page.evaluate(() => getComputedStyle(document.querySelector('.tag.neon')!, '::after').pointerEvents), 'the glow never takes taps').toBe('none');
      expect(await layoutBoxes(page), 'boxes unchanged mid-pulse').toEqual(b0);
      await page.screenshot({ path: join(SHOTS, `37-neon-win-${c.label}-${vp.width}x${vp.height}.png`) });
      await page.evaluate(() => { for (const a of (window as unknown as { __neon: Animation[] }).__neon) a.finish(); });
      expect(await layoutBoxes(page), 'boxes unchanged after the pulse').toEqual(b0);
      const rest = await page.evaluate(() => Number(getComputedStyle(document.querySelector('.tag.neon')!, '::after').opacity));
      expect(rest, 'after the pulse a static ring stays').toBeCloseTo(0.6, 1);

      // the strict layout checks still pass on the finished hand with the glow in place
      await checkLayout(page, `neon ${c.label}`, vp);
      await checkShowdownBadges(page, `neon ${c.label}`);
      if (want.seats.includes(0)) await checkHeroWonPill(page, `neon ${c.label}`, '+25,000');
    });
  }

  test(`neon win flash: reduced motion, ${vp.width}x${vp.height}: no pulse, a static highlight on the same winners`, async ({ browser }) => {
    const { page, show } = await openMocked(browser, true);
    expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
    await page.setViewportSize(vp);
    await arm(page);
    show(resultTable(6, 'hero'));
    await expect(page.locator('.tag.neon')).toHaveCount(1);
    const got = await shown(page);
    expect(got.seats).toEqual([0]);
    expect(got.cards).toEqual(sorted(expected(6, 'hero').cards));
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { __neon: Animation[] }).__neon.length), 'a pulse never started').toBe(0);
    expect(await page.evaluate(() => document.getAnimations().filter((a) => (a as CSSAnimation).animationName === 'neon-pulse').length)).toBe(0);
    const st = await page.evaluate(() => {
      const cs = getComputedStyle(document.querySelector('.tag.neon')!, '::after');
      return { name: cs.animationName, opacity: Number(cs.opacity), shadow: cs.boxShadow };
    });
    expect(st.name, 'no animation').toBe('none');
    expect(st.opacity, 'static ring is visible').toBeCloseTo(0.6, 1);
    expect(st.shadow, 'static ring has a glow').not.toBe('none');
    await page.screenshot({ path: join(SHOTS, `37-neon-win-reduced-motion-${vp.width}x${vp.height}.png`) });
    await checkLayout(page, 'neon reduced motion', vp);
  });
}
