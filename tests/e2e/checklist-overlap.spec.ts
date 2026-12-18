// Gork checklist vs pack 2011, item 1: pot label vs seat avatars/name tags, your name tag and dealer button vs your cards,
// clipped/truncated/off-edge text (incl. the Style Shop rail), and every stack label saying "chips".
// Sizes 390x844, 834x1194, 1194x834 x n = 3..9 x deal / showdown / won, with zero-stack fixtures and with real stacks + hero on the button.
import { test, expect } from '@playwright/test';
import { fakeTable, resultTable, showdownAll } from './fake-table.ts';
import { checklistProblems } from './layout.ts';

// Close every browser.newContext() after each test so background tables do not keep animating
// across specs in the same --workers=1 WebKit process (gate 50374309229: 7 leaked contexts
// starved frame-timings 1194x834).
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close().catch(() => {})));
});

async function mocked(browser: any, vp: { width: number; height: number }) {
  const ctx = await browser.newContext({ viewport: vp });
  await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
  const page = await ctx.newPage(); let sock: any = null, current: any = null;
  await page.routeWebSocket(/\/ws$/, (ws: any) => { sock = ws; ws.onMessage((raw: any) => { const m = JSON.parse(String(raw));
    if (m.t === 'hello') { ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } })); if (current) sock?.send(JSON.stringify({ t: 'table', table: current })); }
    else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' })); }); });
  const show = (v: any) => { current = v; sock?.send(JSON.stringify({ t: 'table', table: v })); };
  await page.goto('/t/ABCDEFGHIJKLMNOP');
  return { page, show };
}

for (const vp of [{ width: 390, height: 844 }, { width: 834, height: 1194 }, { width: 1194, height: 834 }])
  test('checklist overlaps/labels/clipping ' + vp.width + 'x' + vp.height + ': n=3..9, deal / showdown / won', async ({ browser }) => {
    test.setTimeout(400000);
    const { page, show } = await mocked(browser, vp);
    const problems: string[] = [];
    for (let n = 3; n <= 9; n++) for (const stacks of [false, true]) for (const phase of ['deal', 'showdown', 'won']) {
      let v: any = phase === 'deal' ? fakeTable(n, 5000, true) : phase === 'showdown' ? showdownAll(n) : resultTable(n, 'hero');
      if (stacks) {
        v.button = 0;
        v.seats.forEach((s: any, i: number) => { s.stack = i === 0 ? 5400 : 4950; s.allIn = false; });
        if (phase !== 'deal') v.hand.potTotal = v.hand.pot = n * 50;
      }
      show(fakeTable(n, 0, false)); await page.waitForTimeout(300);
      show(v); await page.waitForTimeout(900);
      problems.push(...(await checklistProblems(page, vp.width + 'x' + vp.height + ' ' + n + 'p ' + phase + (stacks ? '-stacks' : ''))));
    }
    await page.goto('/shop'); await page.waitForTimeout(900);
    problems.push(...(await checklistProblems(page, vp.width + 'x' + vp.height + ' shop')));
    expect(problems).toEqual([]);
  });
