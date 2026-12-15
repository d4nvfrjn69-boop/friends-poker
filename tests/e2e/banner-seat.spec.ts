// Gork (Dec 14, 19:17 PST): the result / win banner must not sit over any seat's avatar, name tag, chips, badge or cards, nor over your figure.
// On pack 1851 at 390x844 5 players the split-pot banner lay over the lower seats' avatars and their faces showed through it.
// Sizes 390x844, 834x1194, 1194x834, n = 3..9, result types split / hero wins / opponent wins / won by fold / all-in showdown.
import { test, expect } from '@playwright/test';
import { fakeTable, resultTable, showdownAll } from './fake-table.ts';
import { bannerSeatProblems, statusBadgeProblems } from './layout.ts';

test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close().catch(() => {})));
});

async function mocked(browser: any, vp: { width: number; height: number }) {
  const ctx = await browser.newContext({ viewport: vp });
  await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
  const page = await ctx.newPage(); let sock: any = null, current: any = null;
  await page.routeWebSocket(/\/ws$/, (ws: any) => { sock = ws; ws.onMessage((raw: any) => { const m = JSON.parse(String(raw));
    if (m.t === 'hello') { ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } })); if (current) sock.send(JSON.stringify({ t: 'table', table: current })); }
    else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' })); }); });
  const show = (v: any) => { current = v; sock?.send(JSON.stringify({ t: 'table', table: v })); };
  await page.goto('/t/ABCDEFGHIJKLMNOP');
  return { page, show };
}

for (const vp of [{ width: 390, height: 844 }, { width: 834, height: 1194 }, { width: 1194, height: 834 }])
  test('result banner clear of the seats ' + vp.width + 'x' + vp.height + ': n=3..9, split / hero / opp / fold / all-in showdown', async ({ browser }) => {
    test.setTimeout(300000);
    const { page, show } = await mocked(browser, vp);
    const problems: string[] = [];
    for (let n = 3; n <= 9; n++) for (const kind of ['split', 'hero', 'opp', 'fold', 'allin']) {
      show(fakeTable(n, 0, false)); await page.waitForTimeout(300);
      show(kind === 'allin' ? showdownAll(n) : resultTable(n, kind as any));
      await page.waitForTimeout(900);
      problems.push(...(await bannerSeatProblems(page, vp.width + 'x' + vp.height + ' ' + n + 'p ' + kind)));
    }
    expect(problems).toEqual([]);
  });

// 1194x834 7 players: Player2's ALL-IN badge (deal) sits under the transparent left margin of img.hero-back. The badge is fully readable.
// The check must not count transparent image pixels as covering, but must still catch an opaque cover.
test('1194x834 7p: Player2 status badge under the transparent hero-figure margin is not counted as covered; an opaque cover is caught', async ({ browser }) => {
  const { page, show } = await mocked(browser, { width: 1194, height: 834 });
  show(fakeTable(7, 5000, true)); await page.waitForTimeout(1200);
  expect(await statusBadgeProblems(page, 'deal')).toEqual([]);
  await page.evaluate(() => { const bd = [...document.querySelectorAll('.seat > .tag > .tag-status')].find((b) => (b.closest('.tag') as HTMLElement).dataset.name === 'Player2')!; const r = bd.getBoundingClientRect(); const d = document.createElement('div'); d.id = 'cover-test'; Object.assign(d.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width / 2 + 'px', height: r.height + 'px', background: 'rgb(20,20,20)', zIndex: '99' }); document.body.appendChild(d); });
  expect((await statusBadgeProblems(page, 'deal')).some((p) => p.includes('covered'))).toBe(true);
});
