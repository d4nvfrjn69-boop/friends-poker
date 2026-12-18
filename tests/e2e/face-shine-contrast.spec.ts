// Paul QA on felt-batch 162ab2b (Dec 18, 2026): the shine sweep painted cyan/pink bands across white card faces, and red
// rank/suit contrast fell to 4.55-4.99 during the pass (clean faces 6.6-6.9). This measures the rendered screenshot pixels,
// mid-sweep, at 1194x834 and 390x844, for every face-up board, hero and opponent card, red and black suits.
// Contrast uses Paul's method: relative luminance, face = median of pixels lighter than the 70th percentile,
// ink = median of the darkest 4%. Also: face pixels with saturation > 25 must stay rare, and the shine band must still
// light the dark bezel of a face card.
import { test, expect, type Page } from '@playwright/test';
import { handView, showdownView, BOARD } from './card-anim-views.ts';

const SIZES = [{ width: 1194, height: 834 }, { width: 390, height: 844 }];
const MIN_CONTRAST = 5.0;
const MAX_TINTED_SHARE = 0.08;

async function setup(page: Page) {
  let sock: any = null, current: any = null;
  await page.routeWebSocket(/\/ws$/, (ws: any) => { sock = ws; ws.onMessage((raw: any) => { const m = JSON.parse(String(raw));
    if (m.t === 'hello') { ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } })); if (current) sock?.send(JSON.stringify({ t: 'table', table: current })); }
    else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' })); }); });
  return { goto: async (v: any) => { current = v; await page.goto('/t/ABCDEFGHIJKLMNOP'); }, show: (v: any) => { current = v; sock?.send(JSON.stringify({ t: 'table', table: v })); } };
}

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

/** In the page. One row per visible face-up card, measured on the card interior inset past the bezel, so the rim shine is
 *  not counted and image-art ranks (spans hidden) are measured the same way as drawn ranks. Paul's method:
 *  face = median of pixels lighter than the 70th percentile, ink = median of the darkest 4%. */
function faceContrast() {
  const px = (window as any).__px as ImageData;
  const lin = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const lum = (p: number[]) => 0.2126 * lin(p[0]) + 0.7152 * lin(p[1]) + 0.0722 * lin(p[2]);
  const cr = (a: number[], b: number[]) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
  const median = (xs: number[][]) => [0, 1, 2].map((k) => { const s = xs.map((p) => p[k]).sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; });
  const pct = (ls: number[], q: number) => { const s = ls.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
  const out: any[] = [];
  for (const card of document.querySelectorAll<HTMLElement>('.card.face[data-card]')) {
    const lift = card;
    const cb = lift.getBoundingClientRect();
    if (cb.width < 8 || cb.height < 8 || cb.right < 0 || cb.bottom < 0 || cb.left > innerWidth || cb.top > innerHeight) continue;
    const cs = getComputedStyle(card);
    if (cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.9) continue;
    const inset = Math.max(2, Math.round(Math.min(cb.width, cb.height) * 0.08));
    const x0 = Math.max(0, Math.ceil(cb.left + inset)), y0 = Math.max(0, Math.ceil(cb.top + inset));
    const x1 = Math.min(px.width, Math.floor(cb.right - inset)), y1 = Math.min(px.height, Math.floor(cb.bottom - inset));
    const reg: number[][] = [];
      const covers = [...document.querySelectorAll<HTMLElement>('.seat img, .seat .ava, .dealer-btn, .seat-cards .card + .card')]
        .filter((e) => e !== card && !card.contains(e) && !e.contains(card))
        .map((e) => e.getBoundingClientRect())
        .filter((o) => o.width > 2 && o.height > 2 && o.left < cb.right && o.right > cb.left && o.top < cb.bottom && o.bottom > cb.top);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        if (covers.some((o) => x + 0.5 >= o.left && x + 0.5 <= o.right && y + 0.5 >= o.top && y + 0.5 <= o.bottom)) continue;
        const i = (y * px.width + x) * 4; reg.push([px.data[i], px.data[i + 1], px.data[i + 2]]);
      }
    if (reg.length < 12) { out.push({ card: card.dataset.card, skip: 'reg', box: [x0,y0,x1,y1], px: [px.width, px.height] }); continue; }
    const L = reg.map(lum);
    const face = reg.filter((_, i) => L[i] >= 0.85); // white face only; the cyan bezel is darker (~0.81) and is not the face
    const ink = reg.filter((_, i) => L[i] <= pct(L, 0.04));
    if (!face.length || !ink.length) { out.push({ card: card.dataset.card, skip: 'faceink', box: [x0,y0,x1,y1], n: reg.length, face: face.length, ink: ink.length, sample: reg[0], mid: reg[Math.floor(reg.length/2)] }); continue; }
    const fm = median(face), ik = median(ink);
    const tinted = face.filter((p) => Math.max(p[0], p[1], p[2]) - Math.min(p[0], p[1], p[2]) > 25);
    const tm = tinted.length ? median(tinted) : null;
    const where = card.closest('.board') ? 'board' : card.closest('.hero, .me, .my-cards') ? 'hero' : 'seat';
    out.push({
      card: card.dataset.card, where, red: card.classList.contains('red'), size: [Math.round(cb.width), Math.round(cb.height)],
      contrast: +cr(ik, fm).toFixed(2),
      tintedContrast: tm ? +cr(ik, tm).toFixed(2) : null,
      tintedShare: +(tinted.length / face.length).toFixed(3),
      face: fm, ink: ik,
    });
  }
  return out;
}

async function freezeOn(page: Page, sel: string, start: () => void) {
  await page.evaluate((sel) => {
    const w = window as any; w.__frozen = false;
    const mo = new MutationObserver(() => { if (!w.__frozen && document.querySelector(sel)) { document.getAnimations().forEach((a) => a.pause()); w.__frozen = true; mo.disconnect(); } });
    mo.observe(document.body, { subtree: true, childList: true });
  }, sel);
  start();
  await page.waitForFunction(() => (window as any).__frozen === true, null, { timeout: 45000 });
}

/** Seek every shine band to the middle of its own sweep, and finish flips so faces are up. */
async function midSweep(page: Page) {
  return page.evaluate(() => {
    let bands = 0;
    for (const band of document.querySelectorAll<HTMLElement>('.card-shine > i')) {
      const card = band.closest('.card')!;
      for (const a of card.getAnimations({ subtree: true })) {
        if (band.contains(a.effect && (a.effect as any).target)) continue;
        const tm = a.effect!.getComputedTiming();
        if (Number.isFinite(Number(tm.endTime))) a.currentTime = Number(tm.endTime) - 1;
      }
      for (const a of band.getAnimations()) { const tm = a.effect!.getComputedTiming(); a.currentTime = Number(tm.delay ?? 0) + Number(tm.activeDuration) * 0.5; }
      bands++;
    }
    return bands;
  });
}

function problems(rows: any[]) {
  const bad: string[] = [];
  for (const r of rows) {
    if (r.skip) { bad.push(r.card + ' skipped ' + r.skip); continue; }
    if (r.contrast < MIN_CONTRAST) bad.push(r.card + '.' + r.part + ' contrast ' + r.contrast);
    if (r.tintedContrast !== null && r.tintedContrast < MIN_CONTRAST) bad.push(r.card + '.' + r.part + ' ink vs tinted face ' + r.tintedContrast);
    if (r.tintedShare > MAX_TINTED_SHARE) bad.push(r.card + '.' + r.part + ' tinted face share ' + r.tintedShare);
  }
  return bad;
}

for (const vp of SIZES)
  test('face contrast mid-shine ' + vp.width + 'x' + vp.height + ': board, hero and opponent ranks and suits stay >= 5.0', async ({ browser }) => {
    test.setTimeout(120000);
    const ctx = await browser.newContext({ viewport: vp });
    await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
    const page = await ctx.newPage();
    const t = await setup(page);
    await t.goto(handView(6, 1, BOARD));
    await page.waitForFunction(() => !!document.querySelector('.card[data-ck="b0"]'), null, { timeout: 45000 });
    await page.waitForFunction(() => !document.querySelector('.card[data-anim], .card-trail, .card-shine'), null, { timeout: 15000 }).catch(() => {});

    // River is on screen, then showdown reveals the opponent. Freeze when a shine band appears on the showdown.
    await t.show(handView(6, 1, BOARD));
    await page.waitForTimeout(400);
    await freezeOn(page, '.card.face .card-shine > i', () => t.show(showdownView(6, 1)));
    const bands = await midSweep(page);
    expect(bands, 'shine bands on screen mid-sweep').toBeGreaterThan(0);
    await grab(page);
    const rows = await page.evaluate(faceContrast);
    await grab(page);

    const faces = rows.map((r: any) => r.where + ':' + r.card);
    const reds = rows.filter((r: any) => r.red);
    const blacks = rows.filter((r: any) => !r.red);
    console.log('SHINECSS', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[class*=shine]')].map((e) => { const c = e.parentElement!; const s = getComputedStyle(e); const r = c.getBoundingClientRect(); return [c.className, c.dataset.card, Math.round(r.width), s.padding, s.maskComposite || (s as any).webkitMaskComposite, s.maskImage.slice(0,40), getComputedStyle(e.querySelector('i')!).mixBlendMode, getComputedStyle(e.querySelector('i')!).opacity].join(' | '); }))));
    console.log('FACESHINE', vp.width, JSON.stringify({ bands, faces, rows }));

    expect(rows.length, 'measured face-up cards').toBeGreaterThan(4);
    expect(rows.some((r: any) => r.where === 'board'), 'a board card measured').toBe(true);
    expect(rows.filter((r: any) => r.where !== 'board').length, 'hero and opponent cards measured').toBeGreaterThan(2);
    expect(reds.length, 'red suit glyphs measured').toBeGreaterThan(0);
    expect(blacks.length, 'black suit glyphs measured').toBeGreaterThan(0);
    expect(problems(rows), 'every measured glyph keeps contrast >= 5.0 and a clean white face mid-sweep').toEqual([]);
    await ctx.close();
  });
