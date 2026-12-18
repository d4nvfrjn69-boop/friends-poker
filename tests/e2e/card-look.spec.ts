// Card look (CHECKLIST 61 / 93 / 95): proves the holographic card look is really on screen, from screenshot pixels, not from
// computed styles. Each check reads what a player sees:
// - backs are black glass (dark centre), face cards have a black glass bezel and keep a white face (CHECKLIST 99),
// - a cyan glow just outside the card edge and a cyan projection beam under the card (levitation),
// - a cyan deal trail (seeked to mid-flight) and a bright shine band crossing the card's dark bezel.
// Glow and beam are measured as what they add on screen: the same pixels with and without the glow / beam layers (FX_OFF).
// A control run paints the same cards flat white with no glow, beam or bezel, and every look check must fail on it, so the
// checks cannot pass on a white card.
import { test, expect, type Page } from '@playwright/test';
import { handView, BOARD } from './card-anim-views.ts';

const SIZES = [{ width: 1194, height: 834 }, { width: 390, height: 844 }];
const STYLES = ['toon-ink', 'bubble-bounce', 'sticker-comic'];
// Limits (0-1 luminance, 0-255 cyan excess = mean((g + b) / 2 - r)).
const LOOK = { backMaxL: 0.35, bezelMaxL: 0.42, faceMinL: 0.8, glowMinCyan: 18, beamMinCyan: 18, trailMinCyan: 45, shineMinGainL: 0.25 };
const FX_OFF = '.card > .card-lift::before, .card::before { display: none !important; }';
const FLAT_WHITE = '.card > .card-lift > .card-sheen, .card > .card-lift::after, .card > .card-lift::before, .card::before { display: none !important; } .card.back > .card-lift { background: #fff !important; filter: none !important; }';

async function setup(page: Page) {
  let sock: any = null, current: any = null;
  await page.routeWebSocket(/\/ws$/, (ws: any) => { sock = ws; ws.onMessage((raw: any) => { const m = JSON.parse(String(raw));
    if (m.t === 'hello') { ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } })); if (current) sock?.send(JSON.stringify({ t: 'table', table: current })); }
    else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' })); }); });
  return { goto: async (v: any) => { current = v; await page.goto('/t/ABCDEFGHIJKLMNOP'); }, show: (v: any) => { current = v; sock?.send(JSON.stringify({ t: 'table', table: v })); } };
}

/** Takes a screenshot and keeps its pixels in the page (window.__px) for the samplers below. */
async function grab(page: Page) {
  const b64 = (await page.screenshot()).toString('base64');
  await page.evaluate(async (b64) => {
    const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const bmp = await createImageBitmap(new Blob([u], { type: 'image/png' }));
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext('2d')!; g.drawImage(bmp, 0, 0);
    (window as any).__px = g.getImageData(0, 0, bmp.width, bmp.height);
  }, b64);
}

/** In the page, on window.__px: the look numbers for one face card, one back card and the board's first card. */
function measure() {
  const px = (window as any).__px as ImageData;
  const at = (x: number, y: number) => { x = Math.round(x); y = Math.round(y); const i = (y * px.width + x) * 4; return [px.data[i], px.data[i + 1], px.data[i + 2]]; };
  const L = (p: number[]) => (0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]) / 255;
  const cy = (p: number[]) => (p[1] + p[2]) / 2 - p[0];
  const mean = (pts: number[][], f: (p: number[]) => number) => pts.reduce((s, p) => s + f(at(p[0], p[1])), 0) / Math.max(1, pts.length);
  const grid = (x0: number, y0: number, x1: number, y1: number, n = 6) => { const out: number[][] = []; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) out.push([x0 + ((x1 - x0) * (i + 0.5)) / n, y0 + ((y1 - y0) * (j + 0.5)) / n]); return out; };
  const lift = (sel: string) => { const c = document.querySelector<HTMLElement>(sel); const l = c?.querySelector<HTMLElement>(':scope > .card-lift'); return c && l ? { slot: c.getBoundingClientRect(), face: l.getBoundingClientRect() } : null; };
  const out: Record<string, number | null> = {};
  const back = lift('.seat .card.back');
  if (back) { const f = back.face; out.backL = mean(grid(f.left + f.width * 0.25, f.top + f.height * 0.25, f.right - f.width * 0.25, f.bottom - f.height * 0.25), L); }
  const face = lift('.hero-cards .card.face');
  if (face) {
    const f = face.face;
    const ys = [0.35, 0.45, 0.55, 0.65].map((k) => f.top + f.height * k);
    out.bezelL = mean(ys.flatMap((y) => [[f.left + 1, y], [f.right - 2, y]]), L);
    // Blank face, upper right: the old centre-left box (x 30-55%, y 42-58%) landed on the small suit under the corner rank
    // once phone hero cards were narrowed to 44x62 while the rank stayed 16 px (gate 50058734775: faceL 0.76-0.79, face pixels themselves 255,250,240).
    out.faceL = mean(grid(f.left + f.width * 0.62, f.top + f.height * 0.22, f.right - f.width * 0.16, f.top + f.height * 0.40, 3), L);
  }
  const b0 = lift('.card[data-ck="b0"]');
  if (b0) {
    const f = b0.face, s = b0.slot, ys = [0.4, 0.5, 0.6].map((k) => f.top + f.height * k);
    out.edgeCyan = mean(ys.flatMap((y) => [[f.left - 3, y], [f.right + 2, y]]), cy);
    out.beamCyan = mean([0.4, 0.5, 0.6].flatMap((k) => [[s.left + s.width * k, s.bottom + 4], [s.left + s.width * k, s.bottom + 6]]), cy);
  }
  return out;
}

/** m: the look shot; m0: the same scene with the glow / beam layers off. */
function lookProblems(m: Record<string, number | null>, m0: Record<string, number | null>, tag: string) {
  const glow = m.edgeCyan != null && m0.edgeCyan != null ? m.edgeCyan - m0.edgeCyan : null;
  const beam = m.beamCyan != null && m0.beamCyan != null ? m.beamCyan - m0.beamCyan : null;
  const out: string[] = [];
  const need = (ok: boolean, what: string) => { if (!ok) out.push(tag + ': ' + what); };
  need(m.backL != null && m.backL < LOOK.backMaxL, 'card back not dark glass (L ' + m.backL?.toFixed(2) + ')');
  need(m.bezelL != null && m.bezelL < LOOK.bezelMaxL, 'face card has no dark holo bezel (L ' + m.bezelL?.toFixed(2) + ')');
  need(glow != null && glow > LOOK.glowMinCyan, 'no cyan edge glow (' + glow?.toFixed(0) + ')');
  need(beam != null && beam > LOOK.beamMinCyan, 'no cyan projection beam under the card (' + beam?.toFixed(0) + ')');
  return out;
}

/** Pauses every animation (CSS and Web Animations); release() plays the CSS ones on and finishes the Web Animations ones. */
async function freeze(page: Page) { await page.evaluate(() => document.getAnimations().forEach((a) => a.pause())); }
/** Freezes every animation in the same task the first element matching sel appears (a MutationObserver), so a slow or busy
 *  machine cannot miss a short effect; resolves once frozen. */
async function freezeOn(page: Page, sel: string, start: () => void) {
  await page.evaluate((sel) => {
    const w = window as any; w.__frozen = false;
    const mo = new MutationObserver(() => { if (!w.__frozen && document.querySelector(sel)) { document.getAnimations().forEach((a) => a.pause()); w.__frozen = true; mo.disconnect(); } });
    mo.observe(document.body, { subtree: true, childList: true });
  }, sel);
  start();
  await page.waitForFunction(() => (window as any).__frozen === true, null, { timeout: 45000 });
}
async function release(page: Page) { await page.evaluate(() => document.getAnimations().forEach((a) => { if ((a as any).animationName) a.play(); else { try { a.finish(); } catch { a.cancel(); } } })); }

for (const vp of SIZES)
  for (const style of STYLES)
    test('card look on screen ' + vp.width + 'x' + vp.height + ' ' + style + ': dark holo backs + bezel, white face, edge glow, beam; flat white control fails', async ({ browser }) => {
      test.setTimeout(90000);
      const ctx = await browser.newContext({ viewport: vp });
      await ctx.addInitScript((st) => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); localStorage.setItem('fp.style.p0', st); }, style);
      const page = await ctx.newPage();
      const t = await setup(page);
      const v = handView(6, 1, BOARD.slice(0, 3)); v.seats[3].hasCards = true; // a back on screen
      await t.goto(v);
      const ready = await page.waitForFunction((st) => document.documentElement.dataset.style === st && !!document.querySelector('.seat .card.back') && !!document.querySelector('.card[data-ck="b0"]'), style, { timeout: 45000 }).then(() => true, () => false);
      if (!ready) console.log('NOTREADY', vp.width, style, await page.evaluate(() => JSON.stringify({ style: document.documentElement.dataset.style, backs: document.querySelectorAll('.seat .card.back').length, b0: !!document.querySelector('.card[data-ck="b0"]'), url: location.pathname, body: document.body.innerText.slice(0, 120) })));
      expect(ready, 'table with the chosen style, a back card and the flop on screen').toBe(true);
      await freeze(page); // hold the bob / shimmer still for one clean screenshot
      const shot = async () => { await grab(page); return page.evaluate(measure); };
      const css = (id: string, content: string) => page.evaluate(({ id, content }) => { const e = document.createElement('style'); e.id = id; e.textContent = content; document.head.appendChild(e); }, { id, content });
      const uncss = (id: string) => page.evaluate((id) => document.getElementById(id)?.remove(), id);
      const m = await shot();
      await css('fx-off', FX_OFF);
      const m0 = await shot();
      await uncss('fx-off');
      console.log('LOOK', vp.width, style, JSON.stringify({ m, m0 }));
      expect(lookProblems(m, m0, vp.width + ' ' + style)).toEqual([]);
      expect(m.faceL ?? 0, 'the face stays white (CHECKLIST 99)').toBeGreaterThan(LOOK.faceMinL);
      // control: the same cards flat white with no bezel, glow or beam -> every look check fails
      await css('flat', FLAT_WHITE);
      const f = await shot();
      await css('fx-off', FX_OFF);
      const f0 = await shot();
      console.log('FLAT', vp.width, style, JSON.stringify({ f, f0 }));
      expect(lookProblems(f, f0, 'flat').length, 'every look check fails on a flat white card').toBe(4);
      await ctx.close();
    });

for (const vp of SIZES)
  test('card look in motion ' + vp.width + 'x' + vp.height + ': cyan deal trail mid-flight, shine band crosses the dark bezel', async ({ browser }) => {
    test.setTimeout(90000);
    const ctx = await browser.newContext({ viewport: vp });
    await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
    const page = await ctx.newPage();
    const t = await setup(page);
    await t.goto(handView(6, 1, BOARD));
    await page.waitForFunction(() => !!document.querySelector('.card[data-ck="b0"]'), null, { timeout: 45000 });
    // deal: freeze when the trails exist, seek every trail echo to the middle of its own flight
    await freezeOn(page, '.card-trail', () => t.show(handView(6, 2, [])));
    const trail = await page.evaluate(() => {
      const els = [...document.querySelectorAll<HTMLElement>('.card-trail')];
      // each echo at the point of its flight where it shows most (its opacity peaks part-way, then fades out as it lands)
      const seek = (e: HTMLElement, k: number) => e.getAnimations().forEach((a) => { const tm = a.effect!.getComputedTiming(); a.currentTime = Number(tm.delay ?? 0) + Number(tm.activeDuration) * k; });
      let best = { e: els[0], o: -1, k: 0 };
      const onScreen = (e: HTMLElement) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; };
      for (const e of els) for (let k = 0.1; k < 0.95; k += 0.05) { seek(e, k); const o = parseFloat(getComputedStyle(e).opacity); if (o > best.o && onScreen(e)) best = { e, o, k }; }
      for (const e of els) seek(e, e === best.e ? best.k : 0);
      const r = best.e.getBoundingClientRect();
      return { o: best.o, r: { left: r.left, top: r.top, width: r.width, height: r.height } };
    });
    await grab(page);
    const trailCyan = await page.evaluate((r) => {
      const px = (window as any).__px as ImageData; let s = 0, n = 0;
      for (let i = 1; i < 5; i++) for (let j = 1; j < 5; j++) { const x = Math.round(r.left + (r.width * i) / 5), y = Math.round(r.top + (r.height * j) / 5); if (x < 0 || y < 0 || x >= px.width || y >= px.height) continue; const k = (y * px.width + x) * 4; s += (px.data[k + 1] + px.data[k + 2]) / 2 - px.data[k]; n++; }
      return n ? s / n : 0;
    }, trail.r);
    await release(page);
    // flop: freeze the first board card's shine band, compare its dark bezel with the band off and the band across it
    await page.waitForFunction(() => !document.querySelector('.card[data-anim], .card-trail'), null, { timeout: 8000 });
    await freezeOn(page, '.card[data-ck="b0"] .card-shine > i', () => t.show(handView(6, 2, BOARD.slice(0, 3))));
    const seekBand = (k: number) => page.evaluate((k) => {
      const b0 = document.querySelector<HTMLElement>('.card[data-ck="b0"]')!;
      for (const a of b0.getAnimations({ subtree: true })) { const tm = a.effect!.getComputedTiming(); if (Number.isFinite(Number(tm.endTime))) a.currentTime = Number(tm.endTime) - 1; } // the flip done: face up
      const band = b0.querySelector<HTMLElement>('.card-shine > i')!;
      for (const a of band.getAnimations()) { const tm = a.effect!.getComputedTiming(); a.currentTime = Number(tm.delay ?? 0) + Number(tm.activeDuration) * k; }
      const f = b0.querySelector<HTMLElement>(':scope > .card-lift')!.getBoundingClientRect();
      return { left: f.left, right: f.right, top: f.top, opacity: parseFloat(getComputedStyle(band).opacity) };
    }, k);
    const ringTopMaxL = (f: { left: number; right: number; top: number }) => page.evaluate((f) => {
      const px = (window as any).__px as ImageData; let mx = 0;
      for (let x = Math.ceil(f.left + 4); x < f.right - 4; x++) { const k = (Math.round(f.top + 1) * px.width + x) * 4; mx = Math.max(mx, (0.2126 * px.data[k] + 0.7152 * px.data[k + 1] + 0.0722 * px.data[k + 2]) / 255); }
      return mx;
    }, f);
    // the bezel shimmer off for this card, so only the shine band can light the bezel
    await page.evaluate(() => document.querySelectorAll<HTMLElement>('.card[data-ck="b0"] > .card-lift').forEach((l) => l.style.setProperty('--holo-sheen', 'none')));
    const off = await seekBand(0);
    await grab(page);
    const offL = await ringTopMaxL(off);
    const on = await seekBand(0.5);
    await grab(page);
    const onL = await ringTopMaxL(on);
    await release(page);
    console.log('MOTIONLOOK', vp.width, JSON.stringify({ trailOpacity: trail.o, trailCyan, offL, onL, bandOpacity: on.opacity }));
    expect(trail.o, 'trail echo clearly visible mid-flight').toBeGreaterThan(0.5);
    expect(trailCyan, 'trail is cyan on screen').toBeGreaterThan(LOOK.trailMinCyan);
    expect(offL, 'bezel is dark with the band off').toBeLessThan(0.5);
    expect(onL - offL, 'shine band visibly lights the card as it crosses').toBeGreaterThan(LOOK.shineMinGainL);
    await ctx.close();
  });
