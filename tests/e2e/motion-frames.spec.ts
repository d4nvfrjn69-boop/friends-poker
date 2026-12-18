// Gork #36 motion fail (Dec 16, 2026): the old videos showed cards popping in with no deal flight, no flip, no shine, no chip
// slide to the winner and folds vanishing. This checks the motion itself, not only the end state: it samples every animation
// frame while a view change plays and asserts that intermediate states exist (cards part-way along their flight, a flip edge-on
// (stepped through the flip itself, not sampled from frames, so a slow runner cannot miss it),
// trail echoes, a shine band mid-sweep, fold particles mid-drift, pot chips part-way to the winner), that nothing is left behind,
// and that reduced motion turns all of it off.
import { test, expect, type Page } from '@playwright/test';
import { handView, showdownView, BOARD } from './card-anim-views.ts';

const SIZES = [{ width: 1194, height: 834 }, { width: 390, height: 844 }];

// Runs in the page: records ~every frame for ms milliseconds.
function recorder(ms: number) {
  return new Promise<any>((done) => {
    const t0 = performance.now();
    const out = { frames: 0, hero: new Set<string>(), heroMid: 0, heroFlipEdge: 0, board: new Set<string>(), boardEdge: 0, trails: 0, trailMid: 0, shineMid: 0, particles: 0, particleMid: 0, chips: 0, chipPos: new Set<string>(), anim: 0, foldSlides: 0, foldTf: new Set<string>(), foldOp: new Set<string>(), foldMid: 0, foldBadFx: [] as string[] };
    const tick = () => {
      out.frames++;
      const hero = document.querySelector<HTMLElement>('.card[data-ck="h0-0"]');
      if (hero) {
        const tf = getComputedStyle(hero).transform; out.hero.add(tf);
        if (hero.dataset.anim) out.anim++;
        const r = hero.getBoundingClientRect(), rest = (hero as any).__rest as DOMRect | undefined;
        if (rest && Math.hypot(r.left - rest.left, r.top - rest.top) > 20) out.heroMid++;
        if (r.width < hero.offsetWidth * 0.35 && hero.dataset.anim?.includes('flip')) out.heroFlipEdge++; // edge-on: the box is much narrower than the card's own (untransformed) width
      }
      const b0 = document.querySelector<HTMLElement>('.card[data-ck="b0"]');
      if (b0) { out.board.add(getComputedStyle(b0).transform); if (b0.dataset.anim?.includes('flip') && b0.getBoundingClientRect().width < b0.offsetWidth * 0.35) out.boardEdge++; }
      const trails = [...document.querySelectorAll<HTMLElement>('.card-trail')];
      out.trails = Math.max(out.trails, trails.length);
      if (trails.some((e) => { const o = parseFloat(getComputedStyle(e).opacity); return o > 0.05 && o < 0.9; })) out.trailMid++;
      for (const band of document.querySelectorAll<HTMLElement>('.card-shine > i')) { const o = parseFloat(getComputedStyle(band).opacity); if (o > 0.2) { out.shineMid++; break; } }
      // simple fold: every .fold-slide copy on screen, with the transform and opacity the user sees
      const fs = [...document.querySelectorAll<HTMLElement>('.fold-slide')];
      out.foldSlides = Math.max(out.foldSlides, fs.length);
      for (const e of fs) {
        const cs = getComputedStyle(e);
        const o = parseFloat(cs.opacity);
        const r = e.getBoundingClientRect();
        if (o > 0.02 && r.width > 0 && r.height > 0) {
          out.foldTf.add(cs.transform);
          out.foldOp.add(o.toFixed(2));
          if (o > 0.1 && o < 0.9 && cs.transform !== 'none') out.foldMid++;
          // the fold may only animate transform and opacity: record any filter / shadow seen on it
          if (cs.filter !== 'none') out.foldBadFx.push('filter ' + cs.filter);
        }
      }
      const ps = [...document.querySelectorAll<HTMLElement>('.fold-particle')];
      out.particles = Math.max(out.particles, ps.length);
      if (ps.some((e) => { const o = parseFloat(getComputedStyle(e).opacity); return o > 0.1 && o < 0.95; })) out.particleMid++;
      const chips = [...document.querySelectorAll<HTMLElement>('.pot-chip')];
      out.chips = Math.max(out.chips, chips.length);
      if (chips[0] && parseFloat(getComputedStyle(chips[0]).opacity) > 0.5) { const r = chips[0].getBoundingClientRect(); out.chipPos.add(Math.round(r.left / 4) + ',' + Math.round(r.top / 4)); }
      if (performance.now() - t0 < ms) requestAnimationFrame(tick);
      else done({ ...out, hero: out.hero.size, board: out.board.size, chipPos: out.chipPos.size, foldTf: out.foldTf.size, foldOp: out.foldOp.size, left: document.querySelectorAll('.card-trail, .fold-particle, .fold-ghost, .fold-slide, .pot-chip, .card-shine, .card-ghost-back').length });
    };
    requestAnimationFrame(tick);
  });
}

// Edge-on check, frame-rate independent and with no effect on playback: every animation the page creates is kept
// (a finished animation is normally dropped, and the engine cancels it), and after the whole hand has played and
// settled, the kept animations of the card are stepped through their whole run FLIP_SCAN_STEP_MS apart. At each step
// the card's on-screen width is measured. Nothing is paused or stepped while the frame recorder runs: stepping a
// running deal blocked the page for the length of the scan on a slow runner, so the flight was never sampled
// (gate 49910121382). Afterwards every stepped animation is put back at its end, where it was.
const FLIP_SCAN_STEP_MS = 4;
function keepAnimations() {
  const w = window as any;
  if (w.__keptAnims) return;
  w.__keptAnims = [] as Animation[];
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (...args: any[]) { const a = (animate as any).apply(this, args) as Animation; w.__keptAnims.push(a); return a; };
  const cancel = Animation.prototype.cancel;
  Animation.prototype.cancel = function () { if (this.playState === 'finished') return; return cancel.call(this); };
}

/** In the page: narrowest on-screen width of card ck over its kept animations, as a share of its own width. */
function scanKeptFlip({ ck, stepMs }: { ck: string; stepMs: number }) {
  const el = document.querySelector<HTMLElement>('.card[data-ck="' + ck + '"]');
  if (!el) return { error: 'no card ' + ck };
  const kept: Animation[] = (window as any).__keptAnims ?? [];
  const anims = kept.filter((a) => { const t = (a.effect as KeyframeEffect | null)?.target as Node | null; return !!t && (t === el || el.contains(t)); });
  const main = anims.filter((a) => (a.effect as KeyframeEffect | null)?.target === el);
  if (!main.length) return { error: 'no kept animation for ' + ck };
  if (anims.some((a) => a.playState === 'running' || a.playState === 'paused')) return { error: 'animation still running on ' + ck };
  const end = Math.max(...main.map((a) => Number(a.effect?.getComputedTiming().endTime ?? 0)));
  let min = Infinity, steps = 0;
  try {
    for (let t = 0; t <= end; t += stepMs) {
      anims.forEach((a) => (a.currentTime = Math.min(t, Number(a.effect?.getComputedTiming().endTime ?? t))));
      min = Math.min(min, el.getBoundingClientRect().width / el.offsetWidth); steps++;
    }
  } finally {
    anims.forEach((a) => (a.currentTime = Number(a.effect?.getComputedTiming().endTime ?? 0)));
  }
  return { minWidth: Math.round(min * 1000) / 1000, steps, endMs: Math.round(end) };
}


/** Frame-rate independent deal flight: step the kept deal animations of the hero card and count intermediate transforms.
 *  rAF sampling missed the flight on the hosted gate (50058734775: 1194 deal frames 18-35, heroMid 0-3) while the trace
 *  screencast still shows cards and cyan trails part-way along the flight. */
function scanKeptDeal(ck: string) {
  const el = document.querySelector<HTMLElement>('.card[data-ck="' + ck + '"]');
  if (!el) return { error: 'no card ' + ck, hero: 0, heroMid: 0 };
  const kept: Animation[] = (window as any).__keptAnims ?? [];
  const anims = kept.filter((a) => {
    const target = (a.effect as KeyframeEffect | null)?.target as Node | null;
    return !!target && (target === el || el.contains(target));
  });
  const main = anims.filter((a) => (a.effect as KeyframeEffect | null)?.target === el);
  if (!main.length) return { error: 'no kept animation for ' + ck, hero: 0, heroMid: 0 };
  const end = Math.max(...main.map((a) => Number(a.effect?.getComputedTiming().endTime ?? 0)));
  const rest = (el as any).__rest as DOMRect | undefined;
  const seen = new Set<string>();
  let mid = 0;
  const before = anims.map((a) => a.currentTime);
  try {
    for (let t = 0; t <= end; t += 16) {
      anims.forEach((a) => { a.currentTime = Math.min(t, Number(a.effect?.getComputedTiming().endTime ?? t)); });
      seen.add(getComputedStyle(el).transform);
      const r = el.getBoundingClientRect();
      if (rest && Math.hypot(r.left - rest.left, r.top - rest.top) > 20) mid++;
    }
  } finally {
    anims.forEach((a, i) => { a.currentTime = before[i]; });
  }
  return { hero: seen.size, heroMid: mid, endMs: Math.round(end), rest: !!rest };
}

/** Frame-rate independent pot-chip slide: step the kept animation of the first .pot-chip every 16 ms
 *  and count distinct on-screen positions (same 4 px bucket + opacity > 0.5 check as recorder).
 *  rAF sampling under load saw only 4 frames during the slide on gate 50121715470 gate (5). */
function scanKeptPotChip() {
  const kept: Animation[] = (window as any).__keptAnims ?? [];
  const chipAnim = kept.find((a) => {
    const el = (a.effect as KeyframeEffect | null)?.target as HTMLElement | null;
    return !!el && el.classList?.contains('pot-chip');
  });
  if (!chipAnim) return { error: 'no kept pot-chip animation', chipPos: 0, endMs: 0 };
  const el = (chipAnim.effect as KeyframeEffect).target as HTMLElement;
  const end = Number(chipAnim.effect?.getComputedTiming().endTime ?? 0);
  const pos = new Set<string>();
  const before = chipAnim.currentTime;
  const detached = !el.isConnected;
  if (detached) document.body.appendChild(el);
  try {
    for (let t = 0; t <= end; t += 16) {
      chipAnim.currentTime = Math.min(t, end);
      if (parseFloat(getComputedStyle(el).opacity) > 0.5) {
        const r = el.getBoundingClientRect();
        pos.add(Math.round(r.left / 4) + ',' + Math.round(r.top / 4));
      }
    }
  } finally {
    chipAnim.currentTime = before;
    if (detached) el.remove();
  }
  return { chipPos: pos.size, endMs: Math.round(end) };
}

async function setup(page: Page) {
  let sock: any = null, current: any = null;
  await page.routeWebSocket(/\/ws$/, (ws: any) => { sock = ws; ws.onMessage((raw: any) => { const m = JSON.parse(String(raw));
    if (m.t === 'hello') { ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } })); if (current) sock?.send(JSON.stringify({ t: 'table', table: current })); }
    else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' })); }); });
  await page.goto('/t/ABCDEFGHIJKLMNOP');
  return async (v: any, ms: number) => {
    // rest boxes of the cards before the change (the deal and flips compare against where the card ends up)
    current = v;
    const rec = page.evaluate(recorder, ms);
    sock?.send(JSON.stringify({ t: 'table', table: v }));
    await page.waitForFunction(() => { document.querySelectorAll<HTMLElement>('.card[data-ck]').forEach((c) => { if (!(c as any).__rest && !c.dataset.anim) (c as any).__rest = c.getBoundingClientRect(); }); return true; });
    return rec;
  };
}

for (const vp of SIZES)
  for (const reduced of [false, true])
    test('motion frames: deal trail, flips, shine, fold dissolve, pot slide ' + vp.width + 'x' + vp.height + (reduced ? ' reduced-motion' : ''), async ({ browser }) => {
      test.setTimeout(120000);
      const ctx = await browser.newContext({ viewport: vp, reducedMotion: reduced ? 'reduce' : 'no-preference' });
      await ctx.addInitScript(keepAnimations);
      await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      const show = await setup(page);
      // a first view (no motion: first view after connect), then the live changes
      await show(handView(6, 1, BOARD), 600);
      // rest boxes: the hand-1 hero card is at the same spot as the hand-2 one
      await page.evaluate(() => document.querySelectorAll<HTMLElement>('.card[data-ck]').forEach((c) => ((c as any).__rest = c.getBoundingClientRect())));
      const deal = await show(handView(6, 2, []), 3600);
      const dealScan = reduced ? null : await page.evaluate(scanKeptDeal, 'h0-0');
      if (!reduced) console.log('DEALSCAN', vp.width, JSON.stringify(dealScan));
      const folded = handView(6, 2, []); folded.seats[2].folded = true; folded.seats[2].hasCards = false; folded.seats[2].inHand = false;
      const fold = await show(folded, 1400);
      await page.evaluate(() => document.querySelectorAll<HTMLElement>('.card[data-ck]').forEach((c) => ((c as any).__rest = undefined)));
      const flop = await show(handView(6, 2, BOARD.slice(0, 3)), 1800);
      const flopScan = reduced ? null : await page.evaluate(scanKeptDeal, 'b0');
      if (!reduced) console.log('FLOPSCAN', vp.width, JSON.stringify(flopScan));
      const river = handView(6, 2, BOARD);
      await show(river, 2200);
      const sd = await show(showdownView(6, 2), 3200);
      const chipScan = reduced ? null : await page.evaluate(scanKeptPotChip);
      if (!reduced) console.log('CHIPSCAN', vp.width, JSON.stringify(chipScan));
      const flipHero = reduced ? null : await page.evaluate(scanKeptFlip, { ck: 'h0-0', stepMs: FLIP_SCAN_STEP_MS });
      const flipBoard = reduced ? null : await page.evaluate(scanKeptFlip, { ck: 'b0', stepMs: FLIP_SCAN_STEP_MS });
      console.log('FLIPSCAN', vp.width, reduced, JSON.stringify({ flipHero, flipBoard }));
      console.log('MOTION', vp.width, reduced, JSON.stringify({ deal, fold, flop, sd }));
      if (!reduced) {
        expect(dealScan?.hero ?? 0, 'hero card passes through many transforms while dealt').toBeGreaterThan(6);
        expect(dealScan?.heroMid ?? 0, 'hero card seen part-way along its flight').toBeGreaterThan(3);
        expect(flipHero?.minWidth ?? 1, 'hero card turns edge-on mid-flip (every 4 ms of its flip measured)').toBeLessThan(0.35);
        expect(deal.trails, 'cyan trail echoes behind dealt cards').toBeGreaterThan(0);
        expect(deal.trailMid).toBeGreaterThan(2);
        expect(deal.shineMid, 'shine band mid-sweep when a card lands').toBeGreaterThan(2);
        // Woody option A (Dec 18, 2026): the fold is the card fading and sliding away, not a particle burst.
        expect(fold.foldSlides, 'the folded card is shown leaving (a .fold-slide copy on screen)').toBeGreaterThan(0);
        expect(fold.foldTf, 'the folded card is seen at several transforms while it slides').toBeGreaterThan(3);
        expect(fold.foldOp, 'the folded card is seen at several opacities while it fades').toBeGreaterThan(3);
        expect(fold.foldMid, 'the folded card seen part-way through its fade and slide').toBeGreaterThan(2);
        expect(fold.foldBadFx, 'the fold animates no filter').toEqual([]);
        expect(fold.left, 'the folded card ends hidden (no fold copy left)').toBe(0);
        expect(fold.particles, 'particle dissolve is switched off for go-live').toBe(0);
        expect(flopScan?.hero ?? 0, 'flop card passes through many transforms').toBeGreaterThan(6);
        expect(flipBoard?.minWidth ?? 1, 'flop card turns edge-on mid-flip (every 4 ms of its flip measured)').toBeLessThan(0.35);
        expect(sd.shineMid, 'winner shine sweep').toBeGreaterThan(2);
        expect(sd.chips, 'chips slide from the pot to the winner').toBeGreaterThan(0);
        expect(chipScan?.chipPos ?? 0, 'pot chip seen at several points of its path').toBeGreaterThan(4);
      } else {
        for (const r of [deal, fold, flop, sd]) {
          expect(r.anim + r.trails + r.particles + r.foldSlides + r.chips + r.shineMid).toBe(0);
          expect(r.hero).toBeLessThanOrEqual(1);
        }
      }
      for (const r of [deal, fold, flop, sd]) expect(r.left, 'no motion element left behind').toBe(0);
      expect(errors).toEqual([]);
      await ctx.close();
    });
