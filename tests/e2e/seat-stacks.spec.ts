// Checklist #37: every seated player (incl. hero) has a chip stack docked to its name tag, with the tag's "N chips" line as count.
import { test, expect } from '@playwright/test';
import { fakeTable, resultTable, showdownAll } from './fake-table.ts';
import { seatStackProblems } from './layout.ts';

for (const vp of [{ width: 390, height: 844 }, { width: 834, height: 1194 }, { width: 1194, height: 834 }])
  test('chip stacks docked to tags ' + vp.width + 'x' + vp.height + ': n=3..9, deal / showdown / won', async ({ browser }) => {
    test.setTimeout(400000);
    const ctx = await browser.newContext({ viewport: vp });
    await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
    const page = await ctx.newPage(); let sock: any = null, current: any = null;
    await page.routeWebSocket(/\/ws$/, (ws: any) => { sock = ws; ws.onMessage((raw: any) => { const m = JSON.parse(String(raw));
      if (m.t === 'hello') { ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } })); if (current) sock?.send(JSON.stringify({ t: 'table', table: current })); }
      else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' })); }); });
    const show = (v: any) => { current = v; sock?.send(JSON.stringify({ t: 'table', table: v })); };
    await page.goto('/t/ABCDEFGHIJKLMNOP');
    const problems: string[] = [];
    for (let n = 3; n <= 9; n++) for (const phase of ['deal', 'showdown', 'won']) {
      let v: any = phase === 'deal' ? fakeTable(n, 5000, true) : phase === 'showdown' ? showdownAll(n) : resultTable(n, 'hero');
      v.button = 0;
      v.seats.forEach((s: any, i: number) => { s.stack = i === 0 ? 5400 : 4950; s.allIn = false; });
      if (phase !== 'deal') { v.hand.potTotal = v.hand.pot = n * 50; }
      show(fakeTable(n, 0, false)); await page.waitForTimeout(300);
      show(v); await page.waitForTimeout(900);
      const tag = vp.width + 'x' + vp.height + ' ' + n + 'p ' + phase;
      problems.push(...(await seatStackProblems(page, tag)));
      // docked: each stack touches its own tag box (within 2 px)
      problems.push(...(await page.evaluate((tag) => [...document.querySelectorAll('.seat-stack')].flatMap((st) => {
        const t = st.closest('.tag')!.getBoundingClientRect(), r = st.getBoundingClientRect();
        const gapX = Math.max(t.left - r.right, r.left - t.right, 0), gapY = Math.max(t.top - r.bottom, r.top - t.bottom, 0);
        return gapX > 2 || gapY > 2 ? [`${tag}: ${st.getAttribute('data-testid')} not docked to its tag`] : [];
      }), tag)));
    }
    expect(problems).toEqual([]);
    await ctx.close();
  });
