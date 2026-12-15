// Checklist #34: opponents sit in chairs behind the padded rail, not in round portraits.
import { test, expect } from '@playwright/test';
import { fakeTable } from './fake-table.ts';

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
