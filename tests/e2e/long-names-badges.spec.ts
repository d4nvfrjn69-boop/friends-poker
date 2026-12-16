
// Gork screenshot check + Paul QA (Dec 15, 2026): long nicknames (13-16 chars) show in full on every name tag, including
// your own tag on the phone; your tag marks you with a "You" badge instead of " (You)"; the host has a Host badge on the
// seat tag; signing up as "Host" says the name is reserved; the age-gate legal links share one row on phones.
import { test, expect } from '@playwright/test';
import { fakeTable, resultTable, showdownAll } from './fake-table.ts';

const LONG = ['KonstantinosQL', 'MontgomeryBlake', 'AlexandriaStone', 'BartholomewKing', 'ChristophMeyer', 'MaximilianFord', 'SebastianaCruz', 'TheodoreWalsh', 'GenevievePark'];
const SIZES = [{ width: 390, height: 844 }, { width: 360, height: 780 }, { width: 834, height: 1194 }, { width: 1194, height: 834 }];

async function mocked(browser: any, vp: { width: number; height: number }) {
  const ctx = await browser.newContext({ viewport: vp });
  await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
  const page = await ctx.newPage(); let sock: any = null, current: any = null;
  await page.routeWebSocket(/\/ws$/, (ws: any) => { sock = ws; ws.onMessage((raw: any) => { const m = JSON.parse(String(raw));
    if (m.t === 'hello') { ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } })); if (current) sock?.send(JSON.stringify({ t: 'table', table: current })); }
    else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' })); }); });
  const show = (v: any) => { current = v; sock?.send(JSON.stringify({ t: 'table', table: v })); };
  await page.goto('/t/ABCDEFGHIJKLMNOP');
  return { ctx, page, show };
}

for (const vp of SIZES)
  test('long names in full + You/Host badges ' + vp.width + 'x' + vp.height + ': 9 seats, 15-16 char names, deal / showdown / won', async ({ browser }) => {
    test.setTimeout(300000);
    const { ctx, page, show } = await mocked(browser, vp);
    const problems: string[] = [];
    for (const n of [3, 4, 5, 6, 7, 8, 9]) for (const phase of ['deal', 'showdown', 'won']) {
      const v: any = phase === 'deal' ? fakeTable(n, 400, true) : phase === 'showdown' ? showdownAll(n) : resultTable(n, 'hero');
      v.hostId = 'p1'; // seat 1 is the host, so the host badge is on an opponent tag and your own tag carries "You"
      v.seats.forEach((s: any, i: number) => { s.stack = 1000 * (i + 1); s.allIn = false; s.name = LONG[i]; });
      show(fakeTable(n, 0, false)); await page.waitForTimeout(250);
      show(v); await page.waitForTimeout(900);
      const tag = vp.width + 'x' + vp.height + ' ' + n + 'p ' + phase;
      problems.push(...(await page.evaluate((tag: string) => {
        const out: string[] = [];
        const vis = (e: Element) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
        const tags = [...document.querySelectorAll<HTMLElement>('.seat:not(.empty) > .tag, .hero-tag .tag')];
        for (const t of tags) {
          const nm = t.querySelector<HTMLElement>('.tag-name')!;
          const text = (nm.textContent ?? '').trim();
          if (nm.scrollWidth > nm.clientWidth + 0.5 || nm.scrollHeight > nm.clientHeight + 1) out.push(tag + ': name "' + text + '" is cut (' + nm.scrollWidth + '>' + nm.clientWidth + ')');
          if (/\(You\)/.test(t.textContent ?? '')) out.push(tag + ': tag still shows "(You)" text');
          const fs = parseFloat(getComputedStyle(nm).fontSize);
          if (fs < 11) out.push(tag + ': name "' + text + '" is ' + fs + 'px, under 11px');
          const r = nm.getBoundingClientRect();
          if (r.left < -0.5 || r.right > innerWidth + 0.5) out.push(tag + ': name "' + text + '" off screen');
          // the visible glyphs must be inside the tag box
          const range = document.createRange(); range.selectNodeContents(nm);
          const g = range.getBoundingClientRect(); const tr = t.getBoundingClientRect();
          if (g.left < tr.left - 0.5 || g.right > tr.right + 0.5) out.push(tag + ': name "' + text + '" runs outside its tag');
          const seat = t.getAttribute('data-testid');
          const hero = !!t.closest('.hero-tag');
          const you = t.querySelector('.tag-you');
          if (hero && (!you || !vis(you) || (you.textContent ?? '').trim() !== 'You')) out.push(tag + ': your tag has no visible "You" badge');
          if (!hero && you) out.push(tag + ': ' + seat + ' shows a "You" badge');
          const host = t.querySelector('.tag-host');
          if (seat === 'seat-1' && (!host || !vis(host) || (host.textContent ?? '').trim() !== 'Host')) out.push(tag + ': host seat has no visible Host badge');
          if (seat !== 'seat-1' && host) out.push(tag + ': ' + seat + ' shows a Host badge but is not the host');
          for (const b of [you, host]) if (b && vis(b)) {
            const br = b.getBoundingClientRect();
            if (parseFloat(getComputedStyle(b).fontSize) < 11) out.push(tag + ': badge text under 11px');
            if (br.left < -0.5 || br.right > innerWidth + 0.5 || br.top < -0.5) out.push(tag + ': badge off screen');
            if (Math.min(br.right, g.right) - Math.max(br.left, g.left) > 1 && Math.min(br.bottom, g.bottom) - Math.max(br.top, g.top) > 1) out.push(tag + ': badge covers the name "' + text + '"');
          }
        }
        return out;
      }, tag)));
    }
    expect(problems).toEqual([]);
    await ctx.close();
  });

test('reserved nickname "Host" at sign-up says it is reserved; age-gate legal links on one row on phones', async ({ browser }) => {
  for (const vp of SIZES) {
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage();
    await page.goto('/');
    await page.waitForTimeout(500);
    const rows = await page.evaluate(() => [...document.querySelectorAll('.legal-links a')].map((a) => { const r = a.getBoundingClientRect(); return { t: (a.textContent ?? '').trim(), top: Math.round(r.top), h: Math.round(r.height), sw: (a as HTMLElement).scrollWidth, cw: (a as HTMLElement).clientWidth, lines: Math.round(r.height) }; }));
    expect(rows.length, 'three legal links').toBe(3);
    if (vp.height > vp.width) {
      expect(new Set(rows.map((r) => r.top)).size, vp.width + 'x' + vp.height + ' legal links on one row: ' + JSON.stringify(rows)).toBe(1);
      for (const r of rows) expect(r.h, r.t + ' wraps onto two lines').toBeLessThan(46);
    }
    await page.getByTestId('age-ok').click();
    await page.getByTestId('nickname').fill('Host');
    await page.getByTestId('signup').click();
    await expect(page.getByText('That nickname is reserved. Please pick a different one.')).toBeVisible();
    await expect(page.getByText('Nickname must be 2–16 letters or numbers, and polite.')).toHaveCount(0);
    await ctx.close();
  }
});
