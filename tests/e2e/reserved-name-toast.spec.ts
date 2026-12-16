// Gork screenshot check (Dec 16, 2026, ipad-03-lobby): the "reserved nickname" toast from the earlier sign-up attempt
// was still showing on the lobby. It must show right after a reserved name is submitted, and clear when the name is edited,
// when the name is accepted, and when the lobby loads fresh. Checks run well inside the toast's 4 s auto-hide.
import { test, expect } from '@playwright/test';

const SIZES = [{ width: 1194, height: 834 }, { width: 390, height: 844 }];
const RESERVED = 'That nickname is reserved. Please pick a different one.';

for (const vp of SIZES) {
  const size = vp.width + 'x' + vp.height;

  test('reserved-name toast clears when the name is edited and when it is accepted ' + size, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage();
    const toast = page.getByTestId('toast-error');
    await page.goto('/');
    await page.getByTestId('age-ok').click();

    // shows right after a reserved name is submitted
    await page.getByTestId('nickname').fill('Host');
    await page.getByTestId('signup').click();
    await expect(toast).toHaveText(RESERVED);

    // clears when the name is edited
    await page.getByTestId('nickname').fill('Hostx');
    await expect(toast).toHaveCount(0, { timeout: 1000 });

    // shows again on a new reserved submit, and clears when the name is accepted -> lobby
    await page.getByTestId('nickname').fill('Dealer');
    await page.getByTestId('signup').click();
    await expect(toast).toHaveText(RESERVED);
    await page.getByTestId('nickname').fill('Woody');
    await page.getByTestId('signup').click();
    await expect(page.getByTestId('hello')).toBeVisible();
    await expect(toast).toHaveCount(0, { timeout: 1000 });

    // lobby loads fresh (reload): no leftover toast
    await page.reload();
    await expect(page.getByTestId('hello')).toBeVisible();
    await expect(toast).toHaveCount(0, { timeout: 1000 });
    await ctx.close();
  });

  test('reserved-name toast on rename clears when the new name is edited or accepted ' + size, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage();
    const toast = page.getByTestId('toast-error');
    await page.goto('/');
    await page.getByTestId('age-ok').click();
    await page.getByTestId('nickname').fill('Woody');
    await page.getByTestId('signup').click();
    await expect(page.getByTestId('hello')).toBeVisible();

    const renameBtn = page.getByRole('button', { name: 'Change nickname' });
    await renameBtn.click();
    await page.locator('.modal input').first().fill('Host');
    await page.locator('.modal button.primary').click();
    await expect(toast).toHaveText(RESERVED);

    // edit clears it
    await renameBtn.click();
    await page.locator('.modal input').first().fill('Woody2');
    await expect(toast).toHaveCount(0, { timeout: 1000 });
    // accepted clears it (and stays cleared on the lobby)
    await page.locator('.modal input').first().fill('Host');
    await page.locator('.modal button.primary').click();
    await expect(toast).toHaveText(RESERVED);
    await renameBtn.click();
    await page.locator('.modal input').first().fill('Woody3');
    await page.locator('.modal button.primary').click();
    await expect(page.getByTestId('hello')).toContainText('Woody3');
    await expect(toast).toHaveCount(0, { timeout: 1000 });
    await ctx.close();
  });
}
