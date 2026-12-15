// Checklist #36: every dealt card (community + hole cards) levitates continuously with a cyan beam under it; reduced motion keeps it lifted, still.
import { test, expect } from '@playwright/test';
import { fakeTable, showdownAll } from './fake-table.ts';

const probe = () => [...document.querySelectorAll('.card:not(.slot)')].map((c) => {
  const cs = getComputedStyle(c), b = getComputedStyle(c, '::before');
  const bs = getComputedStyle(c, '::before'); return { y: bs.opacity + '|' + bs.transform, tr: 'beam', beam: b.content !== 'none' && /58, 209, 255/.test(b.backgroundImage), anim: cs.animationName };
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
        // sample over one hover period
        const ys: number[][] = a.map(() => []);
        for (let k = 0; k < 8; k++) { const s = await page.evaluate(probe); s.forEach((c, i) => ys[i]?.push(c.y)); await page.waitForTimeout(450); }
        a.forEach((c, i) => {
          if (!c.beam) problems.push(`${tag}: card ${i} has no cyan beam`);
          
          const span = new Set(ys[i]).size > 1 ? 1 : 0;
          if (!reduced && span < 1) problems.push(`${tag}: card ${i} beam does not pulse (changed ${span.toFixed(2)} px)`);
          if (reduced && span > 0.3) problems.push(`${tag}: card ${i} beam moves under reduced motion (${span.toFixed(2)} px)`);
        });
        const slots = await page.evaluate(() => [...document.querySelectorAll('.card.slot')].filter((c) => getComputedStyle(c, '::before').content !== 'none').length);
        if (slots) problems.push(`${tag}: ${slots} empty slots have a beam`);
      }
      expect(problems).toEqual([]);
      await ctx.close();
    });
