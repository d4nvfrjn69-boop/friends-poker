// Checklist #36: the visible card face (.card-lift) bobs 0-3 px inside its slot (.card) with a contact shadow and cyan beam;
// reduced motion: face held still, lifted. Rank on the visible face stays >= 13 px.
import { test, expect } from '@playwright/test';
import { fakeTable, showdownAll } from './fake-table.ts';

const probe = () => [...document.querySelectorAll('.card:not(.slot)')].map((c) => {
  const l = c.querySelector('.card-lift'), s = c.querySelector('.card-shadow');
  const lr = l?.getBoundingClientRect(), cr = c.getBoundingClientRect();
  const b = getComputedStyle(c, '::before');
  const ty = l ? parseFloat(getComputedStyle(l).translate.split(' ')[1] ?? '0') || 0 : 0;
  return {
    lift: !!l, ty, shadow: s ? parseFloat(getComputedStyle(s).opacity) : -1,
    inside: !!lr && lr.top >= cr.top - 0.5 && lr.bottom <= cr.bottom + 0.5 && lr.left >= cr.left - 0.5 && lr.right <= cr.right + 0.5,
    beam: b.content !== 'none' && /58, 209, 255/.test(b.backgroundImage),
  };
});

for (const vp of [{ width: 390, height: 844 }, { width: 834, height: 1194 }, { width: 1194, height: 834 }])
  for (const reduced of [false, true])
    test(`card levitation ${vp.width}x${vp.height}${reduced ? ' reduced-motion' : ''}`, async ({ browser }) => {
      test.setTimeout(180000);
      const ctx = await browser.newContext({ viewport: vp, reducedMotion: reduced ? 'reduce' : 'no-preference' });
      await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
      const page = await ctx.newPage(); let sock: any = null, current: any = null;
      await page.routeWebSocket(/\/ws$/, (ws: any) => { sock = ws; ws.onMessage((raw: any) => { const m = JSON.parse(String(raw));
        if (m.t === 'hello') { ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } })); if (current) sock?.send(JSON.stringify({ t: 'table', table: current })); }
        else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' })); }); });
      const show = (v: any) => { current = v; sock?.send(JSON.stringify({ t: 'table', table: v })); };
      await page.goto('/t/ABCDEFGHIJKLMNOP');
      const problems: string[] = [];
      for (const [phase, n] of [['deal', 6], ['showdown', 9]] as const) {
        const v: any = phase === 'deal' ? fakeTable(n, 5000, true) : showdownAll(n);
        show(fakeTable(n, 0, false)); await page.waitForTimeout(300);
        show(v); await page.waitForTimeout(1500);
        const tag = `${vp.width}x${vp.height} ${n}p ${phase}`;
        const a = await page.evaluate(probe);
        if (a.length < 2) problems.push(`${tag}: only ${a.length} cards`);
        const ys: number[][] = a.map(() => []), sh: number[][] = a.map(() => []);
        for (let k = 0; k < 9; k++) {
          const s = await page.evaluate(probe);
          s.forEach((c, i) => { ys[i]?.push(c.ty); sh[i]?.push(c.shadow); if (!c.inside) problems.push(`${tag}: card ${i} face leaves its slot`); });
          await page.waitForTimeout(400);
        }
        a.forEach((c, i) => {
          if (!c.lift) problems.push(`${tag}: card ${i} has no visible face element`);
          if (!c.beam) problems.push(`${tag}: card ${i} has no cyan beam`);
          if (c.shadow < 0) problems.push(`${tag}: card ${i} has no contact shadow`);
          const span = Math.max(...ys[i]) - Math.min(...ys[i]);
          if (Math.min(...ys[i]) < -3.2 || Math.max(...ys[i]) > 0.2) problems.push(`${tag}: card ${i} bob out of 0-3 px range`);
          if (!reduced && span < 2) problems.push(`${tag}: card ${i} face does not bob (moved ${span.toFixed(2)} px)`);
          if (!reduced && Math.max(...sh[i]) - Math.min(...sh[i]) < 0.2) problems.push(`${tag}: card ${i} contact shadow does not change`);
          if (reduced && span > 0.1) problems.push(`${tag}: card ${i} moves under reduced motion`);
          if (reduced && !(ys[i][0] < -0.5)) problems.push(`${tag}: card ${i} not lifted under reduced motion`);
        });
      }
      expect(problems).toEqual([]);
      await ctx.close();
    });
