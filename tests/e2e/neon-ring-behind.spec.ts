// Neon ring behind the cards (Gork's rule, Dec 13 2026): in the app the neon win ring sits behind / outside the winning cards,
// never over their faces. Phone 390x844 and iPad 1194x834 showdown, 6 seats: Player 4 (seat 3) wins with J♥ A♥.
// The table view is the suite's fixed-hand fixture over a mocked WebSocket (fake-table.ts resultTable 'opp' + mock-ws.ts),
// with Player 4's cards set to Jh Ah. Pixels are sampled inside each winning card's face box (inset from the card edge, so the
// card's own holo rim is not counted) and none may be a ring colour (neon pink #ff3fae, the cyan glow, or a pink/cyan blend).
// The ring must also be visible just outside the card, so a missing ring cannot pass.
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { resultTable } from './fake-table.ts';
import { openMocked } from './mock-ws.ts';

const SHOTS = process.env.SHOTS_DIR ?? join(process.cwd(), 'test-results/shots');
mkdirSync(SHOTS, { recursive: true });

test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close().catch(() => {})));
});

function player4Wins() {
  const v = resultTable(6, 'opp') as any;
  const p4 = v.seats[3];
  p4.cards = ['Jh', 'Ah'];
    p4.bestKey = 'straightFlush';
  p4.bestCards = ['Ah', 'Kh', 'Qh', 'Jh', 'Th']; // heart straight flush A-T: both of Player 4's cards are in the best five
  v.hand.board = ['2c', '7d', 'Th', 'Kh', 'Qh'];
  return v;
}

type RGB = [number, number, number];
const PINK: RGB = [255, 63, 174];
const CYAN: RGB = [58, 209, 255];
const near = (p: RGB, q: RGB, tol: number) => Math.abs(p[0] - q[0]) <= tol && Math.abs(p[1] - q[1]) <= tol && Math.abs(p[2] - q[2]) <= tol;
/** Ring colour: neon pink, the cyan glow, or a blend of the two (pink+cyan mixes keep R and B well above G). */
function isRing(p: RGB): boolean {
  if (near(p, PINK, 40) || near(p, CYAN, 40)) return true;
  const [r, g, b] = p;
  return r >= 150 && b >= 150 && r - g >= 50 && b - g >= 30;
}

async function ringPixels(page: Page) {
  const boxes = await page.evaluate(() =>
    [...document.querySelectorAll('.card.neon')].map((e) => {
      const r = e.getBoundingClientRect();
      return { card: (e as HTMLElement).dataset.card ?? 'NO-FACE', x: r.left, y: r.top, w: r.width, h: r.height };
    }),
  );
  // decode the screenshot in the page (no PNG library needed in Node)
  const shot = (await page.screenshot()).toString('base64');
  const decoded = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    return { w: c.width, h: c.height, data: Array.from(g.getImageData(0, 0, c.width, c.height).data) };
  }, shot);
  const png = { width: decoded.w, height: decoded.h, data: decoded.data };
  const px = (x: number, y: number): RGB => {
    const i = (png.width * y + x) * 4;
    return [png.data[i], png.data[i + 1], png.data[i + 2]];
  };
  return boxes.map((b) => {
    const insetX = Math.max(3, Math.round(b.w * 0.14));
    const insetY = Math.max(3, Math.round(b.h * 0.1));
    let inside = 0, ringInside = 0;
    const hits: string[] = [];
    for (let y = Math.ceil(b.y + insetY); y <= Math.floor(b.y + b.h - insetY); y++)
      for (let x = Math.ceil(b.x + insetX); x <= Math.floor(b.x + b.w - insetX); x++) {
        if (x < 0 || y < 0 || x >= png.width || y >= png.height) continue;
        inside++;
        const p = px(x, y);
        if (isRing(p)) {
          ringInside++;
          if (hits.length < 5) hits.push(`${x},${y}=rgb(${p.join(',')})`);
        }
      }
    let ringOutside = 0;
    const cx = Math.round(b.x + b.w / 2), cy = Math.round(b.y + b.h / 2);
    for (let d = 1; d <= 6; d++) {
      for (const [x, y] of [[Math.floor(b.x) - d, cy], [Math.ceil(b.x + b.w) + d, cy], [cx, Math.floor(b.y) - d], [cx, Math.ceil(b.y + b.h) + d]])
        if (x >= 0 && y >= 0 && x < png.width && y < png.height && isRing(px(x, y))) ringOutside++;
    }
    return { card: b.card, box: [b.x, b.y, b.w, b.h].map((n) => +n.toFixed(1)), inside, ringInside, ringOutside, hits };
  });
}

for (const vp of [
  { width: 390, height: 844 },
  { width: 1194, height: 834 },
]) {
  test(`neon ring behind cards: Player 4 wins with J♥ A♥, ${vp.width}x${vp.height}: no ring colour inside the winning card faces`, async ({ browser }) => {
    const m = await openMocked(browser, true); // reduced motion: static ring, no pulse
    await m.page.setViewportSize(vp);
    m.show(player4Wins());
    await expect(m.page.locator('[data-testid="seat-3"]')).toHaveAttribute('data-name', 'Player4');
    const p4 = m.page.locator('.seat .seat-cards .card.neon');
    await expect(p4).toHaveCount(2);
    expect((await p4.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.card))).sort()).toEqual(['Ah', 'Jh']);
    await m.page.waitForTimeout(400); // deal animation finished
    await m.page.screenshot({ path: join(SHOTS, `55-neon-ring-behind-cards-${vp.width}x${vp.height}.png`) });
    const res = await ringPixels(m.page);
    console.log('NEONRING', vp.width + 'x' + vp.height, JSON.stringify(res));
    expect(res.length, 'winning cards with a neon ring').toBeGreaterThanOrEqual(2);
    for (const r of res) {
      expect(r.inside, `${r.card}: face pixels sampled`).toBeGreaterThan(20);
      expect(r.ringOutside, `${r.card}: ring visible outside the card edge`).toBeGreaterThan(0);
      expect(r.ringInside, `${r.card}: ring colour pixels inside the face ${r.hits.join(' ')}`).toBe(0);
    }
  });
}
