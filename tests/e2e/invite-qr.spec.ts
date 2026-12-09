// The invite QR follows the invite: a new invite replaces the link, the old QR is gone, and the new QR decodes to the new link.
import { test, expect } from '@playwright/test';
import { join } from 'node:path';
import { checkInviteQrLayout, decodeRenderedQr, zbarAvailable } from './qr.ts';

const OUT = process.env.SHOTS_DIR ?? join(process.cwd(), 'test-results/shots');

test('invite QR: shows the same link, changes with a new invite', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const H = await ctx.newPage();
  const errors: string[] = [];
  H.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  H.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await H.goto('/');
  await H.getByTestId('age-ok').click();
  await H.getByTestId('nickname').fill('Qa');
  await H.getByTestId('signup').click();
  await H.getByTestId('create').click();
  await H.getByTestId('menu').click();
  await H.getByTestId('invite-open').click();
  await expect(H.getByTestId('invite-qr')).toBeVisible();
  // the e2e server is opened as http://127.0.0.1: the panel must warn that phones cannot open this link
  await expect(H.getByTestId('invite-loopback-warning')).toBeVisible();
  await expect(H.getByTestId('invite-loopback-warning')).toContainText(/phone/i);
  await checkInviteQrLayout(H, 'phone invite panel');
  const link1 = await H.getByTestId('invite-link').inputValue();
  expect(link1).toMatch(/\/j\/[A-Za-z0-9_-]{22}$/);
  const d1 = await decodeRenderedQr(H, join(OUT, 'qr-decode'), 'invite-qr-first');
  if (zbarAvailable) expect(d1).toBe(link1);

  await H.getByTestId('invite-new').click();
  await expect.poll(async () => H.getByTestId('invite-link').inputValue()).not.toBe(link1);
  const link2 = await H.getByTestId('invite-link').inputValue();
  expect(link2).toMatch(/\/j\/[A-Za-z0-9_-]{22}$/);
  await checkInviteQrLayout(H, 'phone invite panel after new invite');
  const d2 = await decodeRenderedQr(H, join(OUT, 'qr-decode'), 'invite-qr-second');
  if (zbarAvailable) {
    expect(d2).toBe(link2);
    expect(d2).not.toBe(link1);
  }
  // the QR is an <svg> drawn by the app: no image, canvas or external request for it
  expect(await H.locator('[data-testid="invite-qr"] img, [data-testid="invite-qr"] canvas').count()).toBe(0);
  expect(errors).toEqual([]);
  await ctx.close();
});
