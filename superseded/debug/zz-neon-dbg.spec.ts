import { test } from '@playwright/test';
import { resultTable } from './fake-table.ts';
import { openMocked } from './mock-ws.ts';
test('dbg', async ({ browser }) => {
  const m = await openMocked(browser, true);
  await m.page.setViewportSize({ width: 390, height: 844 });
  const v = resultTable(6, 'opp') as any;
  v.seats[3].cards = ['Jh', 'Ah']; v.seats[3].bestKey = 'straightFlush'; v.seats[3].bestCards = ['Ah','Kh','Qh','Jh','Th'];
  v.hand.board = ['2c','7d','Th','Kh','Qh'];
  m.show(v);
  await m.page.waitForTimeout(800);
  const out = await m.page.evaluate(() => {
    const cards = [...document.querySelectorAll('.seat .seat-cards .card')];
    return cards.map((c) => {
      const cs = getComputedStyle(c);
      const after = getComputedStyle(c, '::after');
      const img = c.querySelector('img');
      const chain: string[] = [];
      let p: Element | null = c;
      while (p && p !== document.body) { const s = getComputedStyle(p); chain.push(p.tagName + '.' + (p as HTMLElement).className + ' z=' + s.zIndex + ' pos=' + s.position + ' op=' + s.opacity + ' f=' + s.filter + ' t=' + s.transform + ' anim=' + s.animationName); p = p.parentElement; }
      return { card: (c as HTMLElement).dataset.card, cls: c.className, anim: cs.animationName, t: cs.transform, op: cs.opacity, f: cs.filter, imgf: img ? getComputedStyle(img).filter : null, afterZ: after.zIndex, afterPos: after.position, chain };
    });
  });
  console.log(JSON.stringify(out, null, 1));
});
