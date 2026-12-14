import { test } from '@playwright/test';
import { showdownAll } from './fake-table.ts';
import { openMocked } from './mock-ws.ts';
test('hero dbg', async ({ browser }) => {
  const m = await openMocked(browser, true);
  await m.page.setViewportSize({ width: 390, height: 844 });
  m.show(showdownAll(2));
  await m.page.waitForTimeout(1200);
  const out = await m.page.evaluate(() => [...document.querySelectorAll('.hero-cards .card')].map((c) => { const s = getComputedStyle(c); const r = c.getBoundingClientRect(); return { cls: c.className, t: s.transform, anim: s.animationName, box: [r.left, r.top, r.right, r.bottom].map((n) => +n.toFixed(1)) }; }));
  const btns = await m.page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => { const r = b.getBoundingClientRect(); return r.top > 700 && r.left < 120 && r.width > 0; }).map((c) => { const r = c.getBoundingClientRect(); return { id: (c as HTMLElement).dataset.testid ?? c.className, box: [r.left, r.top, r.right, r.bottom].map((n) => +n.toFixed(1)) }; }));
  console.log('HERO', JSON.stringify(out), JSON.stringify(btns));
});
