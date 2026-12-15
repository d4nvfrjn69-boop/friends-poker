// Big stacks (100M+): a long chips label must not cut a seat name that shows in full at a normal stack.
import { test, expect } from '@playwright/test';
import { fakeTable } from './fake-table.ts';

const NAMES = ['WoodenHorseHero', 'WoodenHorse', 'Mi', 'Bartholomew', 'Zed', 'Quentin', 'Pepper', 'Longnamexx', 'Jo'];

for (const vp of [{ width: 390, height: 844 }, { width: 834, height: 1194 }, { width: 1194, height: 834 }])
  test('big-stack names not cut ' + vp.width + 'x' + vp.height, async ({ browser }) => {
    test.setTimeout(300000);
    const ctx = await browser.newContext({ viewport: vp });
    await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
    const page = await ctx.newPage(); let sock: any = null, current: any = null;
    await page.routeWebSocket(/\/ws$/, (ws: any) => { sock = ws; ws.onMessage((raw: any) => { const m = JSON.parse(String(raw));
      if (m.t === 'hello') { ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } })); if (current) sock?.send(JSON.stringify({ t: 'table', table: current })); }
      else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' })); }); });
    const show = (v: any) => { current = v; sock?.send(JSON.stringify({ t: 'table', table: v })); };
    await page.goto('/t/ABCDEFGHIJKLMNOP');
    const read = () => page.evaluate(() => [...document.querySelectorAll('.seat:not(.empty) > .tag, .hero-tag .tag')].map((t) => {
      const nm = t.querySelector('.tag-name') as HTMLElement, ch = t.querySelector('.tag-chips') as HTMLElement, r = t.getBoundingClientRect();
      return { name: nm.textContent ?? '', cut: nm.scrollWidth > nm.clientWidth + 0.5, chips: ch.textContent ?? '', chipsCut: ch.scrollWidth > ch.clientWidth + 0.5, off: r.left < 0 || r.right > innerWidth };
    }));
    const problems: string[] = [];
    for (let n = 3; n <= 9; n++) {
      const base = new Map<string, boolean>();
      for (const st of [5400, 99_999_999, 250_000_000, 999_900_000_000]) {
        const v: any = fakeTable(n, 5000, true);
        v.seats.forEach((s: any, i: number) => { s.stack = st; s.allIn = false; s.name = NAMES[i]; });
        show(fakeTable(n, 0, false)); await page.waitForTimeout(250);
        show(v); await page.waitForTimeout(800);
        const tag = `${vp.width}x${vp.height} ${n}p stack ${st}`;
        for (const x of await read()) {
          if (st === 5400) { base.set(x.name, x.cut); continue; }
          if (x.cut && !base.get(x.name)) problems.push(`${tag}: name "${x.name}" cut`);
          if (x.chipsCut) problems.push(`${tag}: chips "${x.chips}" cut`);
          if (!/chips/.test(x.chips)) problems.push(`${tag}: "${x.chips}" missing chips`);
          if (x.off) problems.push(`${tag}: tag of "${x.name}" off screen`);
        }
      }
    }
    expect(problems).toEqual([]);
    await ctx.close();
  });
