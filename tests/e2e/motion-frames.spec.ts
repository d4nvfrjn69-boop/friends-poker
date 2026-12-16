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
    const out = { frames: 0, hero: new Set<string>(), heroMid: 0, heroFlipEdge: 0, board: new Set<string>(), boardEdge: 0, trails: 0, trailMid: 0, shineMid: 0, particles: 0, particleMid: 0, chips: 0, chipPos: new Set<string>(), anim: 0 };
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
      const ps = [...document.querySelectorAll<HTMLElement>('.fold-particle')];
      out.particles = Math.max(out.particles, ps.length);
      if (ps.some((e) => { const o = parseFloat(getComputedStyle(e).opacity); return o > 0.1 && o < 0.95; })) out.particleMid++;
      const chips = [...document.querySelectorAll<HTMLElement>('.pot-chip')];
      out.chips = Math.max(out.chips, chips.length);
      if (chips[0] && parseFloat(getComputedStyle(chips[0]).opacity) > 0.5) { const r = chips[0].getBoundingClientRect(); out.chipPos.add(Math.round(r.left / 4) + ',' + Math.round(r.top / 4)); }
      if (performance.now() - t0 < ms) requestAnimationFrame(tick);
      else done({ ...out, hero: out.hero.size, board: out.board.size, chipPos: out.chipPos.size, left: document.querySelectorAll('.card-trail, .fold-particle, .fold-ghost, .pot-chip, .card-shine, .card-ghost-back').length });
    };
    requestAnimationFrame(tick);
  });
}

// Runs in the page once the card's flip has started: pauses its animations, steps them through their whole run
// (FLIP_SCAN_STEP_MS apart), measures the card's on-screen width at each step, then puts every animation back where it
// was and lets it play on. Frame-rate independent: a slow runner draws fewer frames, but every step of the flip is still
// measured. Returns the narrowest width as a share of the card's own width, or undefined while the flip has not started.
const FLIP_SCAN_STEP_MS = 4;
function flipScan({ ck, stepMs }: { ck: string; stepMs: number }) {
  const el = document.querySelector<HTMLElement>('.card[data-ck="' + ck + '"]');
  if (!el || !el.dataset.anim?.includes('flip')) return undefined;
  const anims = el.getAnimations({ subtree: true });
  const main = anims.filter((a) => (a.effect as KeyframeEffect | null)?.target === el);
  if (!main.length) return undefined;
  const was = anims.map((a) => ({ a, t: a.currentTime, playing: a.playState !== 'paused' && a.playState !== 'finished' }));
  let min = Infinity, steps = 0, end = 0;
  try {
    anims.forEach((a) => a.pause());
    end = Math.max(...main.map((a) => Number(a.effect?.getComputedTiming().endTime ?? 0)));
    for (let t = 0; t <= end; t += stepMs) {
      anims.forEach((a) => (a.currentTime = Math.min(t, Number(a.effect?.getComputedTiming().endTime ?? t))));
      min = Math.min(min, el.getBoundingClientRect().width / el.offsetWidth); steps++;
    }
  } catch (e) {
    return { error: String(e) };
  } finally {
    was.forEach(({ a, t, playing }) => { a.currentTime = t; if (playing) a.play(); });
  }
  return { minWidth: Math.round(min * 1000) / 1000, steps, endMs: Math.round(end) };
}

async function setup(page: Page) {
  let sock: any = null, current: any = null;
  await page.routeWebSocket(/\/ws$/, (ws: any) => { sock = ws; ws.onMessage((raw: any) => { const m = JSON.parse(String(raw));
    if (m.t === 'hello') { ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } })); if (current) sock?.send(JSON.stringify({ t: 'table', table: current })); }
    else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' })); }); });
  await page.goto('/t/ABCDEFGHIJKLMNOP');
  return async (v: any, ms: number, flipCk?: string) => {
    // rest boxes of the cards before the change (the deal and flips compare against where the card ends up)
    current = v;
    const rec = page.evaluate(recorder, ms);
    sock?.send(JSON.stringify({ t: 'table', table: v }));
    await page.waitForFunction(() => { document.querySelectorAll<HTMLElement>('.card[data-ck]').forEach((c) => { if (!(c as any).__rest && !c.dataset.anim) (c as any).__rest = c.getBoundingClientRect(); }); return true; });
    const flip = flipCk ? await page.waitForFunction(flipScan, { ck: flipCk, stepMs: FLIP_SCAN_STEP_MS }, { polling: 'raf', timeout: 5000 }).then((h) => h.jsonValue(), (e) => ({ error: String(e).slice(0, 300) })) : null;
    return { ...(await rec), flip };
  };
}

for (const vp of SIZES)
  for (const reduced of [false, true])
    test('motion frames: deal trail, flips, shine, fold dissolve, pot slide ' + vp.width + 'x' + vp.height + (reduced ? ' reduced-motion' : ''), async ({ browser }) => {
      test.setTimeout(120000);
      const ctx = await browser.newContext({ viewport: vp, reducedMotion: reduced ? 'reduce' : 'no-preference' });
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
      const deal = await show(handView(6, 2, []), 3600, reduced ? undefined : 'h0-0');
      const folded = handView(6, 2, []); folded.seats[2].folded = true; folded.seats[2].hasCards = false; folded.seats[2].inHand = false;
      const fold = await show(folded, 1400);
      await page.evaluate(() => document.querySelectorAll<HTMLElement>('.card[data-ck]').forEach((c) => ((c as any).__rest = undefined)));
      const flop = await show(handView(6, 2, BOARD.slice(0, 3)), 1800, reduced ? undefined : 'b0');
      const river = handView(6, 2, BOARD);
      await show(river, 2200);
      const sd = await show(showdownView(6, 2), 3200);
      console.log('MOTION', vp.width, reduced, JSON.stringify({ deal, fold, flop, sd }));
      if (!reduced) {
        expect(deal.hero, 'hero card passes through many transforms while dealt').toBeGreaterThan(6);
        expect(deal.heroMid, 'hero card seen part-way along its flight').toBeGreaterThan(3);
        expect(deal.flip?.minWidth ?? 1, 'hero card turns edge-on mid-flip (every 4 ms of its flip measured)').toBeLessThan(0.35);
        expect(deal.trails, 'cyan trail echoes behind dealt cards').toBeGreaterThan(0);
        expect(deal.trailMid).toBeGreaterThan(2);
        expect(deal.shineMid, 'shine band mid-sweep when a card lands').toBeGreaterThan(2);
        expect(fold.particles, 'fold dissolves into particles').toBeGreaterThan(8);
        expect(fold.particleMid).toBeGreaterThan(3);
        expect(flop.board, 'flop card passes through many transforms').toBeGreaterThan(6);
        expect(flop.flip?.minWidth ?? 1, 'flop card turns edge-on mid-flip (every 4 ms of its flip measured)').toBeLessThan(0.35);
        expect(sd.shineMid, 'winner shine sweep').toBeGreaterThan(2);
        expect(sd.chips, 'chips slide from the pot to the winner').toBeGreaterThan(0);
        expect(sd.chipPos, 'pot chip seen at several points of its path').toBeGreaterThan(4);
      } else {
        for (const r of [deal, fold, flop, sd]) {
          expect(r.anim + r.trails + r.particles + r.chips + r.shineMid).toBe(0);
          expect(r.hero).toBeLessThanOrEqual(1);
        }
      }
      for (const r of [deal, fold, flop, sd]) expect(r.left, 'no motion element left behind').toBe(0);
      expect(errors).toEqual([]);
      await ctx.close();
    });
