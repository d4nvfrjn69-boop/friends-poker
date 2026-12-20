
// Seat clip regression (Gork ask-oaayop): at 4 players the phone side seats were pushed outward, and a wide name tag
// ("5,000 room chips") widens the centred seat box, which pushed the left side portrait past the screen edge
// (390x844: portrait left -7.9 px; 360x780: -13.1 px). Measures the drawn portrait (.bust) edges against the viewport.
import { test, expect, type Page } from '@playwright/test';
import { fakeTable, showdownAll, resultTable } from './fake-table.ts';

type Edge = { seat: string; left: number; right: number };

async function open(browser: any, vp: { width: number; height: number }) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
  const page: Page = await ctx.newPage();
  let sock: any = null;
  await page.routeWebSocket(/\/ws$/, (ws: any) => {
    sock = ws;
    ws.onMessage((raw: any) => {
      const m = JSON.parse(String(raw));
      if (m.t === 'hello') ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } }));
      else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' }));
    });
  });
  await page.goto('/t/ABCDEFGHIJKLMNOP');
  return { ctx, page, send: (v: any) => sock.send(JSON.stringify({ t: 'table', table: v })) };
}

// Real stacks in the thousands, as in the rehearsal where the clip was found.
function wide(v: any) {
  v.seats.forEach((s: any, i: number) => { s.stack = i === 0 ? 5400 : 4950 + i * 50; });
  return v;
}
function foldedSide(v: any) {
  const s = v.seats[1];
  s.folded = true; s.inHand = false; s.cards = null; s.hasCards = false;
  return v;
}

async function portraitEdges(page: Page): Promise<Edge[]> {
  return page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.seat:not(.empty)')].map((s) => {
    const r = (s.querySelector('.bust') ?? s).getBoundingClientRect();
    return { seat: s.className, left: +r.left.toFixed(1), right: +r.right.toFixed(1) };
  }));
}

for (const vp of [{ width: 390, height: 844 }, { width: 360, height: 780 }, { width: 1194, height: 834 }]) {
  test('4 players ' + vp.width + 'x' + vp.height + ': side-seat portraits are drawn fully inside the screen', async ({ browser }) => {
    test.setTimeout(90000);
    const { ctx, page, send } = await open(browser, vp);
    try {
      const problems: string[] = [];
      const cases: [string, any][] = [
        ['deal', wide(fakeTable(4, 5000, true))],
        ['deal folded side seat', foldedSide(wide(fakeTable(4, 5000, true)))],
        ['showdown', wide(showdownAll(4))],
        ['showdown folded side seat', foldedSide(wide(showdownAll(4)))],
        ['won', wide(resultTable(4, 'opp'))],
      ];
      for (const [name, v] of cases) {
        send(fakeTable(4, 0, false));
        await page.waitForTimeout(300);
        send(v);
        await page.waitForTimeout(1200);
        const edges = await portraitEdges(page);
        expect(edges.length, name + ': 3 opponent seats').toBe(3);
        for (const e of edges) {
          if (e.left < -0.5) problems.push(vp.width + 'x' + vp.height + ' ' + name + ': portrait of "' + e.seat + '" starts at ' + e.left + ' px, past the left edge');
          if (e.right > vp.width + 0.5) problems.push(vp.width + 'x' + vp.height + ' ' + name + ': portrait of "' + e.seat + '" ends at ' + e.right + ' px, past the right edge (' + vp.width + ')');
        }
        console.log('EDGES', vp.width, name, JSON.stringify(edges.map((e) => e.seat.replace('seat ', '') + ' ' + e.left + '..' + e.right)));
      }
      expect(problems).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
}
