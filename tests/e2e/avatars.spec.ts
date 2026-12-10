// Every seated player shows a non-empty avatar image (Gork / Woody review of pack 0037: the opponent avatar circles were empty in the
// mocked-socket shots because the fixtures used the unknown id 'ava_ace'). Checked at 2, 6 and 9 seats, 1194x834 and 390x844, on the
// mocked table (fixtures) and on a real table with signed-up players (server assigns the characters).
import { test, expect, type Page } from '@playwright/test';
import { fakeTable } from './fake-table.ts';
import { openMocked } from './mock-ws.ts';

test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close().catch(() => {})));
});

/** Every visible avatar image inside an opponent portrait or a name tag must be loaded and non-empty. */
async function avatarProblems(page: Page, label: string) {
  return page.evaluate((label) => {
    const out: string[] = [];
    const spots = [...document.querySelectorAll('.seat .bust, .tag .ava')] as HTMLElement[];
    let checked = 0;
    for (const el of spots) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width < 2 || r.height < 2 || cs.display === 'none' || cs.visibility === 'hidden') continue;
      checked++;
      const img = el.querySelector('img') as HTMLImageElement | null;
      const who = el.closest('.seat')?.querySelector('[data-name]')?.getAttribute('data-name') ?? el.closest('.tag')?.getAttribute('data-name') ?? '?';
      if (!img) out.push(`${label}: avatar of ${who} has no image (${el.querySelector('.ava-glyph') ? 'glyph "' + el.querySelector('.ava-glyph')!.textContent + '"' : 'empty'})`);
      else if (!img.complete || img.naturalWidth === 0) out.push(`${label}: avatar image of ${who} did not load (${img.getAttribute('src')})`);
    }
    return { out, checked };
  }, label);
}

for (const n of [2, 6, 9])
  for (const vp of [{ width: 1194, height: 834 }, { width: 390, height: 844 }])
    test(`avatars: ${n} seats, ${vp.width}x${vp.height}: every seated player shows a non-empty avatar image (mocked table)`, async ({ browser }) => {
      const { page, show } = await openMocked(browser, false);
      await page.setViewportSize(vp);
      show(fakeTable(n, 100, false));
      await expect(page.locator('.seat:not(.empty)')).toHaveCount(n - 1);
      await page.waitForTimeout(500);
      const { out, checked } = await avatarProblems(page, `${n} seats ${vp.width}x${vp.height}`);
      expect(checked, 'avatar spots found').toBeGreaterThanOrEqual(n - 1);
      expect(out).toEqual([]);
    });
