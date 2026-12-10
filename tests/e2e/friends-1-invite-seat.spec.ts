// Friends 1/6: 18+ gate, nickname, lobby, private room, invite panel + QR (decoded), Bee by link, Cy by code, host approves, all sit.
// Split out of the old friends.spec.ts (now tests/e2e/superseded/friends.spec.ts, not run). Step map: tests/e2e/FRIENDS-SPLIT-COVERAGE.md.
import { test, expect } from '@playwright/test';
import { join } from 'node:path';
import { checkLayout } from './layout.ts';
import { checkInviteQrLayout, decodeRenderedQr, zbarAvailable, qrDecodeLog } from './qr.ts';
import { createKit, enter, IPAD, PHONE, SHOTS } from './friends-kit.ts';

test('friends 1/6 invite and seat: age gate, room, invite + QR, join by link and code, approve, sit', async ({ browser }) => {
  const k = createKit('1-invite-seat');
  const { newPlayer, closePlayer, shot } = k;
  const host = await newPlayer(browser);
  const bee = await newPlayer(browser);
  const cy = await newPlayer(browser, PHONE);
  const H = host.page, B = bee.page, C = cy.page;

  // 18+ notice + nickname
  await H.goto('/');
  await shot(H, '01-age-gate');
  await H.getByTestId('age-ok').click();
  await H.getByTestId('nickname').fill('Ace');
  await shot(H, '02-nickname');
  await H.getByTestId('signup').click();
  await expect(H.getByTestId('hello')).toHaveText('Hi, Ace');
  await expect(H.getByTestId('wallet')).toHaveText('10,000 chips');
  await shot(H, '03-lobby');

  // create private room
  await H.getByTestId('table-name-input').fill('Friday Felt');
  await H.getByTestId('create').click();
  await expect(H.getByTestId('table-name')).toHaveText('Friday Felt');
  await expect(H.getByTestId('blinds')).toHaveText('Blinds 25/50 chips');
  await H.getByTestId('menu').click();
  await H.getByTestId('invite-open').click();
  const link = await H.getByTestId('invite-link').inputValue();
  const code = (await H.getByTestId('invite-code').textContent())!.trim();
  expect(link).toMatch(/\/j\/[A-Za-z0-9_-]{22}$/);
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  // QR next to the link and code: it must encode exactly the shown invite link (decoded from the rendered pixels when zbarimg is installed)
  await expect(H.getByTestId('invite-qr')).toBeVisible();
  for (const vp of [IPAD, PHONE]) {
    await H.setViewportSize(vp);
    await H.waitForTimeout(250);
    await checkInviteQrLayout(H, `invite panel ${vp.width}x${vp.height}`);
    const decoded = await decodeRenderedQr(H, join(SHOTS, 'qr-decode'), `invite-qr-${vp.width}x${vp.height}`);
    qrDecodeLog.push(`${vp.width}x${vp.height}: ${decoded === null ? 'SKIPPED (zbarimg not installed)' : decoded === link ? 'decoded == invite link' : 'MISMATCH ' + decoded}`);
    if (zbarAvailable) expect(decoded, `QR decoded at ${vp.width}x${vp.height}`).toBe(link);
  }
  await H.setViewportSize(IPAD);
  await shot(H, '04b-invite-loopback');
  await H.keyboard.press('Escape');
  await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });

  // Bee joins by link, Cy by code; host approves both
  await enter(B, link, 'Bee');
  await expect(B.getByText('Request sent. Waiting for the host to approve you.')).toBeVisible();
  await enter(C, '/', 'Cy');
  await C.getByTestId('code-input').fill(code.toLowerCase());
  await C.getByTestId('join').click();
  await expect(C.getByTestId('pending')).toBeVisible();
  await H.getByTestId('menu').click();
  await H.getByTestId('host-open').click();
  await expect(H.getByTestId('approve-Bee')).toBeVisible();
  await shot(H, '05-host-requests');
  await H.getByTestId('approve-Bee').click();
  await H.getByTestId('approve-Cy').click();
  await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });
  await expect(B.getByTestId('table-name')).toHaveText('Friday Felt');
  await expect(C.getByTestId('table-name')).toHaveText('Friday Felt');

  // sit and deal
  await H.getByTestId('sit-0').click();
  await B.getByTestId('sit-1').click();
  await C.getByTestId('sit-2').click();
  await expect(H.getByTestId('stack-0')).toHaveText('5,000 room chips');
  await shot(H, '06-seated');
  await checkLayout(H, 'seated');
  await H.getByTestId('deal').click();
  // the friends are done with their part: close their contexts now
  await closePlayer(bee);
  await closePlayer(cy);
  await closePlayer(host);
  await k.finish(k.qrInfo());
});
