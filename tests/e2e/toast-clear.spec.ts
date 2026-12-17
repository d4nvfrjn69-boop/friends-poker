// Gork #36 (Dec 16): while the reserved-name toast is up it covered the footer links (Privacy, Terms, Refund) and, on the phone, the
// "Play money" lines. The toast must not touch any of them, nor the rename dialog's field and buttons, at every size.
import { test, expect, type Page } from '@playwright/test';

const SIZES = [{ width: 390, height: 844 }, { width: 360, height: 780 }, { width: 834, height: 1194 }, { width: 1194, height: 834 }];
const GUARD = '.footer p, .legal-links a, .badge, [data-testid="notice"], [data-testid="nobots"], .modal button, .modal input, [data-testid="hello"]';

async function covered(page: Page): Promise<string[]> {
  return page.evaluate((sel) => {
    const t = document.querySelector('[data-testid="toast-error"]');
    if (!t) return ['no toast'];
    const a = t.getBoundingClientRect();
    const out: string[] = [];
    for (const e of document.querySelectorAll(sel)) {
      const b = e.getBoundingClientRect(), cs = getComputedStyle(e);
      if (b.width < 1 || b.height < 1 || cs.visibility === 'hidden' || cs.display === 'none') continue;
      const x = Math.min(a.right, b.right) - Math.max(a.left, b.left), y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (x > 0 && y > 0) out.push('toast covers "' + (e.textContent || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 30) + '"');
    }
    if (a.top < 0 || a.bottom > innerHeight) out.push('toast off screen');
    return out;
  }, GUARD);
}

for (const vp of SIZES)
  test('reserved-name toast clear of footer, play-money lines and dialog ' + vp.width + 'x' + vp.height, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage();
    await page.goto('/');
    await page.getByTestId('age-ok').click();
    await page.getByTestId('nickname').fill('Host');
    await page.getByTestId('signup').click();
    await expect(page.getByTestId('toast-error')).toBeVisible();
    const problems = (await covered(page)).map((p) => 'sign-up: ' + p);
    await page.getByTestId('nickname').fill('Toaster' + vp.width);
    await page.getByTestId('signup').click();
    await expect(page.getByTestId('hello')).toBeVisible();
    await page.getByRole('button', { name: 'Change nickname' }).click();
    await page.locator('.modal input').first().fill('Host');
    await page.locator('.modal button.primary').click();
    await expect(page.getByTestId('toast-error')).toBeVisible();
    if (process.env.TOAST_SHOT) await page.screenshot({ path: process.env.TOAST_SHOT + '-' + vp.width + '.png' });
    problems.push(...(await covered(page)).map((p) => 'rename: ' + p));
    await page.keyboard.press('Escape');
    expect(problems).toEqual([]);
    await ctx.close();
  });
