// Gork's rule (Paul r7 PASS, card-anim 27c68b4): on the phone the back-view figure's head (top 40 %) is 0 % covered by any card and at least
// 80 % of the figure is visible, measured on opaque pixels (alpha >= 40). Sizes 390x844, 834x1194, 1194x834, n = 2..9, deal / showdown / won,
// over a mocked WebSocket. Every problem of a case is listed. Fails on the layout before the phone hero-row fix (head 97.5 % covered).
import { test, expect } from '@playwright/test';
import { fakeTable, resultTable, showdownAll } from './fake-table.ts';
import { heroHeadProblems } from './layout.ts';

test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close().catch(() => {})));
});

for (const vp of [{ width: 390, height: 844 }, { width: 834, height: 1194 }, { width: 1194, height: 834 }])
  test(`hero head clear of the cards ${vp.width}x${vp.height}: n=2..9, deal / showdown / won`, async ({ browser }) => {
    test.setTimeout(300000);
    const ctx = await browser.newContext({ viewport: vp });
    await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
    const page = await ctx.newPage(); let sock: any = null, current: any = null;
    await page.routeWebSocket(/\/ws$/, (ws) => { sock = ws; ws.onMessage((raw) => { const m = JSON.parse(String(raw));
      if (m.t === 'hello') { ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } })); if (current) sock.send(JSON.stringify({ t: 'table', table: current })); }
      else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' })); }); });
    const show = (v: any) => { current = v; sock?.send(JSON.stringify({ t: 'table', table: v })); };
    await page.goto('/t/ABCDEFGHIJKLMNOP');
    const problems: string[] = [];
    for (let n = 2; n <= 9; n++) for (const phase of ['deal', 'showdown', 'won']) {
      if (phase === 'deal') show(fakeTable(n, 5000, true));
      else { show(fakeTable(n, 0, false)); await page.waitForTimeout(300); show(phase === 'showdown' ? showdownAll(n) : resultTable(n, 'hero')); }
      await page.waitForTimeout(900);
      await page.evaluate(() => document.getAnimations().forEach((a) => { try { a.finish(); } catch {} }));
      problems.push(...(await heroHeadProblems(page, `${vp.width}x${vp.height} ${n}p ${phase}`)));
    }
    expect(problems).toEqual([]);
  });
