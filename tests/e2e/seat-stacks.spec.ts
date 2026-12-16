// Checklist #37: every seated player (incl. hero) has a chip stack on the felt in front of its seat, scaled to stack size, with the tag's "N chips" line as count.
import { test, expect } from '@playwright/test';
import { fakeTable, resultTable, showdownAll } from './fake-table.ts';
import { seatStackProblems, motionSettled } from './layout.ts';

for (const vp of [{ width: 390, height: 844 }, { width: 360, height: 780 }, { width: 834, height: 1194 }, { width: 1194, height: 834 }])
  test('chip stacks on the felt ' + vp.width + 'x' + vp.height + ': n=3..9, deal / showdown / won', async ({ browser }) => {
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
      v.seats.forEach((s: any, i: number) => { s.stack = 1000 * (i + 1); s.allIn = false; });
      if (phase !== 'deal') { v.hand.potTotal = v.hand.pot = n * 50; }
      show(fakeTable(n, 0, false)); await page.waitForTimeout(300);
      show(v); await page.waitForTimeout(900);
      const tag = vp.width + 'x' + vp.height + ' ' + n + 'p ' + phase;
      // stacks are checked where the cards rest: wait out the deal / flip / pot motion (fails closed after 6 s)
      const unsettled = await motionSettled(page, tag);
      problems.push(...unsettled);
      if (!unsettled.length) problems.push(...(await seatStackProblems(page, tag)));
      // belongs to its own seat (in that seat's DOM), sits on the felt outside its own name tag, and is close to its own seat
      problems.push(...(await page.evaluate((tag) => {
        const R = (e: Element) => e.getBoundingClientRect();
        return [...document.querySelectorAll<HTMLElement>('.seat-stack')].flatMap((st) => {
          const out: string[] = [];
          const id = st.getAttribute('data-testid') ?? '';
          const own = st.closest('.seat, .hero');
          const seatNo = id.replace('seat-stack-', '');
          const ownTag = own?.querySelector('.tag');
          if (!own || ownTag?.getAttribute('data-testid') !== 'seat-' + seatNo) out.push(tag + ': ' + id + ' is not inside its own seat');
          const r = R(st);
          if (ownTag) { const t = R(ownTag); if (r.left < t.right - 1 && r.right > t.left + 1 && r.top < t.bottom - 1 && r.bottom > t.top + 1) out.push(tag + ': ' + id + ' sits on its name tag'); }
          const parts = own ? [...own.querySelectorAll('.bust, .seat-cards, .hero-cards, .tag')].filter((e) => R(e).width > 0).map(R) : [];
          if (parts.length) {
            const gap = Math.min(...parts.map((q) => Math.hypot(Math.max(q.left - r.right, r.left - q.right, 0), Math.max(q.top - r.bottom, r.top - q.bottom, 0))));
            if (gap > 140) out.push(tag + ': ' + id + ' is ' + Math.round(gap) + ' px away from its seat');
          }
          return out;
        });
      }, tag)));
      // scaled to stack size: bigger stacks are never shorter, and stacks of different sizes do not all have the same height
      problems.push(...(await page.evaluate((tag) => {
        const xs = [...document.querySelectorAll<HTMLElement>('.seat-stack')].map((st) => ({ lv: Number(st.dataset.levels), h: st.getBoundingClientRect().height }));
        for (const a of xs) for (const b of xs) if (a.lv > b.lv && a.h < b.h - 0.5) return [tag + ': a stack of level ' + a.lv + ' is shorter than level ' + b.lv];
        if (new Set(xs.map((x) => x.lv)).size > 1 && new Set(xs.map((x) => Math.round(x.h))).size < 2) return [tag + ': chip stacks do not change height with stack size'];
        return [];
      }, tag)));
    }
    expect(problems).toEqual([]);
    await ctx.close();
  });
