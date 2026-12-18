// Neon win flash, deterministic: the table view is faked over a mocked WebSocket (page.routeWebSocket), like chipslide.spec.ts.
// A finished hand (result showing) makes the winning seat tag(s) and the winning SHOWN cards (the winners' best five that are face
// up: their own hole cards and the board) pulse once and then stay as a static ring. Fold-win: only the seat glows. Split pot: every
// winner glows. Nothing that is not face up ever glows. The pulse is paused by an in-page MutationObserver the moment it starts, so
// the assertions never race the 1.5 s. Reduced motion: no pulse, the same ring is simply there.
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { resultTable, fakeTable } from './fake-table.ts';
import { openMocked } from './mock-ws.ts';
import { checkLayout, checkShowdownBadges, checkHeroWonPill } from './layout.ts';

// Every test makes its own contexts with browser.newContext (a mocked socket page each). Playwright only closes them when the worker
// ends, so ~60 open pages kept animating and starved the later tests (loop 2357, load 100). Close them after each test.
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close().catch(() => {})));
});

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
    // split board 4c 5d 6h 9s Kd (fixture fix 5dd2d28): the winners' straight 4-8 = board 4c 5d 6h + hero 7s 8s + opp 7h 8d
    case 'split': return { seats: [0, opp], cards: ['4c', '5d', '6h', '7h', '7s', '8d', '8s'] };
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
      show(fakeTable(c.n, 0, false)); // the hand is being played: this is a live change when the result comes next
      await expect(page.locator('.table-screen')).toBeVisible();
      await page.waitForTimeout(300);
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
      const peaks = info.frames.filter((f) => f.op >= 0.99).map((f) => f.off * info.duration);
      expect(peaks.length, 'the pulse peaks twice').toBe(2);
      for (let i = 1; i < peaks.length; i++) expect(peaks[i] - peaks[i - 1], 'peak to peak, ms (3 Hz = 333 ms)').toBeGreaterThanOrEqual(500);

      // nothing moves or gets covered: every box (tags, cards, won pill, D, pot, action bar if any) is identical at the start, mid and end
      // the cards' own motion (motion #36: board flips of a runout, the showdown reveal, the win shine, the pot-to-winner chips, up to
      // about 2.5 s) ends first; the paused pulse does not advance. Fails closed after 8 s.
      await page.waitForFunction(() => !document.querySelector('.card[data-anim], .card-trail, .fold-particle, .fold-ghost, .fold-slide, .pot-chip, .card-shine, .card-ghost-back'), null, { timeout: 8000 });
      await page.waitForTimeout(100);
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
      expect(rest, 'after the pulse a static ring stays').toBeCloseTo(0.9, 1);
      if (c.kind === 'hero') await expectDistinctRing(page);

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
    show(fakeTable(6, 0, false)); // a live change, so the pulse WOULD play without reduced motion
    await expect(page.locator('.table-screen')).toBeVisible();
    await page.waitForTimeout(300);
    await arm(page);
    show(resultTable(6, 'hero'));
    await expect(page.locator('.tag.neon')).toHaveCount(1);
    expect(await page.locator('.table-screen.flash-pulse').count(), 'the table is flagged as a live result').toBe(1);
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
    expect(st.opacity, 'static ring is visible').toBeCloseTo(0.9, 1);
    expect(st.shadow, 'static ring has a glow').not.toBe('none');
    await expectDistinctRing(page);
    await page.screenshot({ path: join(SHOTS, `37-neon-win-reduced-motion-${vp.width}x${vp.height}.png`) });
    await checkLayout(page, 'neon reduced motion', vp);
  });

  // the first view after a connect is already the finished hand: the static ring only, no pulse
  test(`neon win flash: result already showing on connect, ${vp.width}x${vp.height}: static ring only, no pulse`, async ({ browser }) => {
    const { page, show } = await openMocked(browser, false);
    await page.setViewportSize(vp);
    await arm(page);
    show(resultTable(6, 'hero'));
    await expect(page.locator('.tag.neon')).toHaveCount(1);
    await page.waitForTimeout(500);
    expect(await page.locator('.table-screen.flash-pulse').count(), 'not a live change').toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __neon: Animation[] }).__neon.length), 'no pulse ever started').toBe(0);
    const st = await page.evaluate(() => { const cs = getComputedStyle(document.querySelector('.tag.neon')!, '::after'); return { name: cs.animationName, opacity: Number(cs.opacity) }; });
    expect(st.name).toBe('none');
    expect(st.opacity, 'the static ring is there').toBeCloseTo(0.9, 1);
    expect((await shown(page)).cards, 'same winners and cards as when it pulses').toEqual(sorted(expected(6, 'hero').cards));
    await expectDistinctRing(page);
  });

  // the hand ends while the connection is down: the first view after the reconnect is the result, even though the page was
  // showing the same hand live before. Static ring, no pulse.
  test(`neon win flash: result seen first after a RECONNECT, ${vp.width}x${vp.height}: static ring only, no pulse`, async ({ browser }) => {
    const { page, show, quiet, drop } = await openMocked(browser, false);
    await page.setViewportSize(vp);
    show(fakeTable(6, 0, false)); // hand 1 live
    await expect(page.locator('.table-screen')).toBeVisible();
    await page.waitForTimeout(300);
    await arm(page);
    quiet(resultTable(6, 'hero')); // hand 1 ends while we are offline
    drop();
    await expect(page.locator('.tag.neon')).toHaveCount(1, { timeout: 15000 }); // the client reconnects by itself and gets the result view first
    await page.waitForTimeout(500);
    expect(await page.locator('.table-screen.flash-pulse').count(), 'a view that came with the reconnect is not a live change').toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __neon: Animation[] }).__neon.length), 'no pulse').toBe(0);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.tag.neon')!, '::after').animationName)).toBe('none');
  });
}

/** The winner's static ring (.neon) is clearly different from the losers' shown-best-cards ring (.card.hi): another colour and thicker. */
async function expectDistinctRing(page: Page) {
  const r = await page.evaluate(() => {
    const parse = (v: string) => [...v.matchAll(/(rgba?\([^)]+\))\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+(-?[\d.]+)px(?:\s+(-?[\d.]+)px)?/g)].map((m) => ({ color: m[1], blur: Number(m[4]), spread: Number(m[5] ?? 0) }));
    const ring = (shadows: { color: string; blur: number; spread: number }[]) => shadows.filter((x) => x.blur === 0).sort((a, b) => b.spread - a.spread)[0];
    const neonCard = document.querySelector('.card.neon');
    const hi = document.querySelector('.card.hi:not(.neon)');
    return {
      hasHi: !!hi,
      neon: neonCard ? ring(parse(getComputedStyle(neonCard, '::after').boxShadow)) : null,
      hi: hi ? ring(parse(getComputedStyle(hi.querySelector(':scope > .card-lift') ?? hi).boxShadow)) : null, // #36: the gold ring is painted on the visible face
      neonTag: ring(parse(getComputedStyle(document.querySelector('.tag.neon')!, '::after').boxShadow)),
    };
  });
  expect(r.hasHi, 'a loser has a shown best-cards ring (.card.hi) to compare with').toBe(true);
  expect(r.neon && r.hi, 'both rings could be read').toBeTruthy();
  expect(r.neon!.color, 'winner ring colour differs from the .hi gold').not.toBe(r.hi!.color);
  expect(r.neon!.spread, 'winner ring is thicker than .hi').toBeGreaterThan(r.hi!.spread);
  expect(r.neonTag.spread, 'the seat tag ring is the same thick ring').toBeGreaterThan(r.hi!.spread);
}
