// Style switcher (Woody, Dec 10): Settings offers cartoon styles only (no Classic), default = first cartoon style,
// the choice is saved per player and survives a reload / reopen. Checked at 1194x834 and 390x844.
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SHOTS = process.env.SHOTS_DIR ?? join(process.cwd(), 'test-results/shots');
mkdirSync(SHOTS, { recursive: true });

test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close().catch(() => {})));
});

async function signup(page: Page, name: string) {
  await page.getByTestId('age-ok').click();
  await page.getByTestId('nickname').fill(name);
  await page.getByTestId('signup').click();
  await expect(page.getByTestId('style-switcher')).toBeVisible();
}

for (const vp of [
  { width: 1194, height: 834 },
  { width: 390, height: 844 },
]) {
  test('style switcher ' + vp.width + 'x' + vp.height + ': cartoon styles only, default first, switch saved, survives reload, per player', async ({ browser, baseURL }) => {
    const errors: string[] = [];
    const bad: string[] = [];
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const A = await ctx.newPage();
    A.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    A.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    A.on('response', (r) => r.status() >= 400 && bad.push(r.status() + ' ' + new URL(r.url()).pathname));
    await A.goto(baseURL + '/');
    await signup(A, 'Styla');

    const sw = A.getByTestId('style-switcher');
    const ids = await sw.locator('button').evaluateAll((bs) => bs.map((b) => (b.getAttribute('data-testid') ?? '').replace(/^style-/, '')));
    expect(ids.length).toBeGreaterThanOrEqual(2);
    expect(ids).not.toContain('classic');
    await expect(sw).not.toContainText(/classic/i);
    expect(await A.evaluate(() => document.documentElement.dataset.style)).toBe(ids[0]);
    await expect(A.getByTestId('style-' + ids[0])).toHaveAttribute('aria-pressed', 'true');
    await sw.scrollIntoViewIfNeeded();
    await A.screenshot({ path: join(SHOTS, '50-style-switcher-default-' + vp.width + 'x' + vp.height + '.png') });

    const pick = ids[ids.length - 1];
    await A.getByTestId('style-' + pick).click();
    await expect(A.getByTestId('style-' + pick)).toHaveAttribute('aria-pressed', 'true');
    expect(await A.evaluate(() => document.documentElement.dataset.style)).toBe(pick);
    await A.screenshot({ path: join(SHOTS, '51-style-switcher-' + pick + '-' + vp.width + 'x' + vp.height + '.png') });

    // survives a reload (reopen)
    await A.reload();
    await expect(A.getByTestId('style-' + pick)).toHaveAttribute('aria-pressed', 'true');
    expect(await A.evaluate(() => document.documentElement.dataset.style)).toBe(pick);
    const keys = await A.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('fp.style.')));
    expect(keys.length).toBe(1);
    expect(await A.evaluate((k) => localStorage.getItem(k), keys[0])).toBe(pick);
    await A.getByTestId('style-switcher').scrollIntoViewIfNeeded();
    await A.screenshot({ path: join(SHOTS, '52-style-switcher-after-reload-' + vp.width + 'x' + vp.height + '.png') });

    // per player: a second player in a fresh browser starts at the default
    const ctx2 = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const B = await ctx2.newPage();
    await B.goto(baseURL + '/');
    await signup(B, 'Other');
    expect(await B.evaluate(() => document.documentElement.dataset.style)).toBe(ids[0]);

    expect(errors).toEqual([]);
    expect(bad).toEqual([]);
  });
}
