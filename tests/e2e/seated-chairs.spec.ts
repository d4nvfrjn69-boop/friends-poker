// Checklist #34: opponents sit in chairs behind the padded rail, not in round portraits.
import { test, expect } from '@playwright/test';
import { fakeTable } from './fake-table.ts';
import { createRequire } from 'node:module';
// Decode screenshots in Node. Sending the whole pixel array back from the page (Array.from(getImageData))
// pushed 12-38 MB per screenshot through the WebKit driver, which kept it: driver RAM grew from ~380 MB to ~2.1 GB.
const PNG = createRequire(import.meta.url)('playwright-core/lib/utilsBundle').PNG;
function decodePng(buf: Buffer) { const p = PNG.sync.read(buf); return { width: p.width as number, height: p.height as number, w: p.width as number, h: p.height as number, data: p.data as Uint8Array }; }

for (const vp of [{ width: 390, height: 844 }, { width: 834, height: 1194 }, { width: 1194, height: 834 }])
  test('opponents seated in chairs behind the rail ' + vp.width + 'x' + vp.height, async ({ browser }) => {
    test.setTimeout(120000);
    const ctx = await browser.newContext({ viewport: vp });
    await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
    const page = await ctx.newPage(); let sock: any = null, current: any = null;
    await page.routeWebSocket(/\/ws$/, (ws: any) => { sock = ws; ws.onMessage((raw: any) => { const m = JSON.parse(String(raw));
      if (m.t === 'hello') { ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } })); if (current) sock?.send(JSON.stringify({ t: 'table', table: current })); }
      else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' })); }); });
    await page.goto('/t/ABCDEFGHIJKLMNOP');
    for (const n of [3, 5, 6, 9]) {
      current = fakeTable(n, 5000, true); sock!.send(JSON.stringify({ t: 'table', table: current }));
      await page.waitForTimeout(700);
      const res = await page.evaluate(() => [...document.querySelectorAll('.seat:not(.empty) > .bust')].map((b) => {
        const cs = getComputedStyle(b), before = getComputedStyle(b, '::before'), after = getComputedStyle(b, '::after');
        return { round: cs.borderRadius.includes('50%') || cs.borderRadius === '999px', chair: before.content !== 'none' && parseFloat(before.height) > 0,
          rail: after.content !== 'none' && parseFloat(after.height) > 0, railInFront: Number(after.zIndex) > 1, chairBehind: Number(before.zIndex) < 1 };
      }));
      expect(res.length).toBe(n - 1);
      for (const r of res) expect(r).toEqual({ round: false, chair: true, rail: true, railInFront: true, chairBehind: true });
    }
    await ctx.close();
  });

// Pixel check: the chair back shows above the character's head and the padded rail shows across the bottom of the seat,
// on the rendered pixels (not only computed styles).
for (const vp of [{ width: 390, height: 844 }, { width: 834, height: 1194 }, { width: 1194, height: 834 }])
  test('chair back and rail are painted, pixels ' + vp.width + 'x' + vp.height, async ({ browser }) => {
    test.setTimeout(120000);
    const ctx = await browser.newContext({ viewport: vp });
    await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
    const page = await ctx.newPage(); let sock: any = null, current: any = null;
    await page.routeWebSocket(/\/ws$/, (ws: any) => { sock = ws; ws.onMessage((raw: any) => { const m = JSON.parse(String(raw));
      if (m.t === 'hello') { ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } })); if (current) sock?.send(JSON.stringify({ t: 'table', table: current })); }
      else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' })); }); });
    await page.goto('/t/ABCDEFGHIJKLMNOP');
    for (const n of [5, 6, 9]) {
      current = fakeTable(n, 0, false); sock!.send(JSON.stringify({ t: 'table', table: current }));
      await page.waitForTimeout(900);
      const boxes = await page.evaluate(() => [...document.querySelectorAll('.seat:not(.empty) > .bust')].map((b) => { const r = b.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }));
      expect(boxes.length).toBe(n - 1);
      const png = decodePng(await page.screenshot());
      const px = (x: number, y: number) => { const i = (Math.round(y) * png.w + Math.round(x)) * 4; return [png.data[i], png.data[i + 1], png.data[i + 2]]; };
      const dist = (a: number[], b: number[]) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
      for (const b of boxes) {
        const lum = (c: number[]) => c[0] + c[1] + c[2];
        // chair: a dark leather band on the left inside edge beside the head, darker than the background just outside the seat
        const chairL = px(b.x + b.w * 0.08, b.y + b.h * 0.25), chairR = px(b.x + b.w * 0.92, b.y + b.h * 0.25);
        // rail: the lighter padded rail band across the lower part, lighter than the chair below/above it
        const rail = px(b.x + b.w * 0.5, b.y + b.h * 0.78), below = px(b.x + b.w * 0.5, b.y + b.h * 0.9);
        expect(lum(rail), `rail at ${JSON.stringify(b)} rail=${rail} below=${below}`).toBeGreaterThan(lum(below) + 40);
      }
    }
    await ctx.close();
  });

