// Gork (Dec 16, card-look 6ea63f9 review): on the phone the hero's hole cards overlapped the shoulder of the hero's back-view
// avatar. Rule: on phone portrait (390x844, 360x780) none of the hero's hole cards may cover any opaque pixel (alpha >= 40) of the
// hero's avatar (.hero-back), measured on the avatar image's own pixels mapped through its box. n = 3..9, deal / showdown / won,
// all 3 styles, over a mocked WebSocket. Also checks the hero cards stay clear of the hero name tag and inside the screen.
// Fails closed when the avatar image or the cards are missing.
import { test, expect } from '@playwright/test';
import { fakeTable, resultTable, showdownAll } from './fake-table.ts';

const STYLES = ['toon-ink', 'bubble-bounce', 'sticker-comic'];

async function heroAvatarOverlap(page: any) {
  return page.evaluate(async () => {
    let img = document.querySelector('.hero-back') as HTMLImageElement | null;
    if (!img) return { err: 'no hero avatar (.hero-back)' };
    const end = Date.now() + 5000;
    for (;;) {
      img = document.querySelector('.hero-back') as HTMLImageElement | null;
      if (!img) return { err: 'no hero avatar (.hero-back)' };
      const src = img.getAttribute('src');
      try { await img.decode(); } catch { return { err: 'hero avatar image did not load' }; }
      if (img.getAttribute('src') === src && img.complete && img.naturalWidth > 0) break;
      if (Date.now() > end) return { err: 'hero avatar image did not settle' };
      await new Promise((r) => setTimeout(r, 50));
    }
    const q = img.getBoundingClientRect(); const W = Math.round(q.width), H = Math.round(q.height);
    if (W < 2 || H < 2) return { err: 'hero avatar has no size' };
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d')!;
    let px: Uint8ClampedArray;
    try { g.drawImage(img, 0, 0, W, H); px = g.getImageData(0, 0, W, H).data; } catch { return { err: 'hero avatar pixels cannot be read' }; }
    const cardEls = [...document.querySelectorAll('.hero-cards .card')];
    if (cardEls.length < 2) return { err: 'hero hole cards missing (' + cardEls.length + ')' };
    const cards = cardEls.map((e) => ((e.querySelector(':scope > .card-lift')) || e).getBoundingClientRect());
    const tagEl = document.querySelector('.hero-tag .tag');
    const tag = tagEl ? tagEl.getBoundingClientRect() : null;
    let opaque = 0, hit = 0, shoulderHit = 0, rightmostHit = -1e9, avatarRight = -1e9;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (px[(y * W + x) * 4 + 3] < 40) continue;
      opaque++;
      const sx = q.left + x + 0.5, sy = q.top + y + 0.5;
      avatarRight = Math.max(avatarRight, sx);
      if (cards.some((c) => sx >= c.left && sx <= c.right && sy >= c.top && sy <= c.bottom)) {
        hit++; if (y >= 0.4 * H && y < 0.7 * H) shoulderHit++;
        rightmostHit = Math.max(rightmostHit, sx);
      }
    }
    if (!opaque) return { err: 'hero avatar has no opaque pixels' };
    const cardRight = Math.max(...cards.map((c) => c.right));
    const cardLeft = Math.min(...cards.map((c) => c.left));
    const tagOverlap = tag ? cards.some((c) => c.right > tag.left && c.left < tag.right && c.bottom > tag.top && c.top < tag.bottom) : false;
    return {
      hit, shoulderHit, opaque, avatarRight: +avatarRight.toFixed(1), cardLeft: +cardLeft.toFixed(1), cardRight: +cardRight.toFixed(1),
      tagLeft: tag ? +tag.left.toFixed(1) : null, tagOverlap, offscreen: cardLeft < 0 || cardRight > innerWidth,
    };
  });
}

for (const style of STYLES) for (const vp of [{ width: 390, height: 844 }, { width: 360, height: 780 }])
  test(`hero cards clear of the hero avatar ${style} ${vp.width}x${vp.height}: 3-9 players, deal / showdown / won`, async ({ browser }) => {
    test.setTimeout(420000);
    const ctx = await browser.newContext({ viewport: vp });
    await ctx.addInitScript((st) => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); localStorage.setItem('fp.style.p0', st); }, style);
    const page = await ctx.newPage(); let sock: any = null, current: any = null;
    await page.routeWebSocket(/\/ws$/, (ws: any) => { sock = ws; ws.onMessage((raw: any) => { const m = JSON.parse(String(raw));
      if (m.t === 'hello') { ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } })); if (current) sock?.send(JSON.stringify({ t: 'table', table: current })); }
      else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' })); }); });
    const show = (v: any) => { current = v; sock?.send(JSON.stringify({ t: 'table', table: v })); };
    await page.goto('/t/ABCDEFGHIJKLMNOP');
    const problems: string[] = [];
    for (let n = 3; n <= 9; n++) for (const phase of ['deal', 'showdown', 'won']) {
      if (phase === 'deal') show(fakeTable(n, 5000, true));
      else { show(fakeTable(n, 0, false)); await page.waitForTimeout(300); show(phase === 'showdown' ? showdownAll(n) : resultTable(n, 'hero')); }
      await page.waitForTimeout(1200);
      await page.evaluate(() => document.getAnimations().forEach((a) => { if ((a as any).iterations !== Infinity && a.effect?.getComputedTiming().iterations !== Infinity) { try { a.finish(); } catch {} } }));
      await page.waitForTimeout(200);
      const tag = `${style} ${vp.width}x${vp.height} ${n}p ${phase}`;
      const r: any = await heroAvatarOverlap(page);
      if (r.err) { problems.push(`${tag}: ${r.err}`); continue; }
      console.log('SHOULDER', tag, JSON.stringify(r));
      if (r.hit > 0) problems.push(`${tag}: hero cards cover ${r.hit} opaque avatar px (${r.shoulderHit} in the shoulder band); avatar right ${r.avatarRight}, cards ${r.cardLeft}..${r.cardRight}`);
      if (r.tagOverlap) problems.push(`${tag}: hero cards overlap the hero name tag`);
      if (r.offscreen) problems.push(`${tag}: hero cards off screen`);
    }
    expect(problems).toEqual([]);
    await ctx.close();
  });
