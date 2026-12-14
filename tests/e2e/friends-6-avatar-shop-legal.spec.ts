// Friends 6/6: avatar picker (the seat tag shows it to the host), Style Shop + cart + checkout-off sheet, tip jar (off), daily refill,
// stats, legal pages with the draft banner.
// Split out of the old friends.spec.ts (superseded/, not run). Step map: tests/e2e/FRIENDS-SPLIT-COVERAGE.md.
import { test, expect } from '@playwright/test';
import { createKit, openRoom, post } from './friends-kit.ts';
import { expectSeatAvatar } from './avatar-check.ts';

test('friends 6/6 avatar, shop and legal: avatar on the seat, shop cart, tips off, daily refill, stats, legal pages', async ({ browser }) => {
  const k = createKit('6-avatar-shop-legal');
  const { shot, closePlayer } = k;
  const { host, bee, H, B } = await openRoom(browser, k);
  // the daily-refill step moves the server day with a test hook; start from day 0 so this spec does not depend on what ran before it
  await post(H, '/__test/day?offset=0');
  await H.reload();

  // avatar picker: pick Hana + Star ring, save; seat tag shows it
  await B.goto('/avatar');
  await B.getByTestId('pick-char_hana').click();
  await B.getByTestId('pick-frame_star').click();
  await expect(B.getByTestId('pick-frame_crown').locator('.lock')).toBeVisible();
  await shot(B, '16-avatar-picker');
  await B.getByTestId('picker-save').click();
  await expect(B.getByTestId('picker-save')).toHaveText('Saved');
  await B.goBack();
  // identity (data-char = char_hana) + the img src is the active approved style's char_hana slot in /styles/manifest.json
  await expectSeatAvatar(H, '[data-testid="seat-1"] .ava', 'char_hana');
  await expect(H.locator('[data-testid="seat-1"] .ava')).toHaveAttribute('data-frame', 'frame_star');
  await closePlayer(bee); // Bee's part is over

  // Style Shop: preview Galaxy, cart with several items, checkout -> not-available sheet
  await H.goto('/shop');
  await expect(H.getByTestId('shop-tagline')).toHaveText('Looks only - no chips, no advantage');
  await shot(H, '17-shop');
  await H.getByTestId('preview').click();
  await shot(H, '18-shop-preview-galaxy');
  await H.getByTestId('featured').getByTestId('get-felt_galaxy').click();
  await H.getByTestId('rail-cardback').click();
  await H.getByTestId('get-cardback_gold').click();
  await H.getByTestId('rail-bundle').click();
  await H.getByTestId('get-bundle_neon5').click();
  await H.getByTestId('cart-open').click();
  await expect(H.getByTestId('cart-total')).toHaveText('$6.97'); // 1.99 + 1.99 + 2.99 (DRAFT)
  await shot(H, '19-cart');
  const chipsBefore = await H.evaluate(() => 0);
  await H.getByTestId('checkout').click();
  await expect(H.getByTestId('checkout-sheet')).toContainText('Nothing was charged');
  await shot(H, '20-checkout-sheet');
  await H.getByTestId('sheet-close').click();
  void chipsBefore;

  // tip jar from settings only
  await H.goto('/');
  await H.getByTestId('open-support').click();
  // checkout is OFF: the Tip $3/$5/$10 buttons are disabled and a note says nothing is charged
  for (const c of [300, 500, 1000]) await expect(H.getByTestId(`tip-${c}`)).toBeDisabled();
  await expect(H.getByTestId('tip-off-note')).toHaveText('Not available yet, nothing is charged.');
  await shot(H, '21-support');
  await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });

  // daily refill (server day moves forward via test hook)
  await expect(H.getByTestId('daily')).toBeVisible();
  await H.getByTestId('daily').click();
  await expect(H.getByTestId('toast-notice')).toContainText('+5,000 free chips added');
  await expect(H.getByTestId('wallet')).toHaveText('15,000 chips');
  await expect(H.getByTestId('daily-done')).toBeVisible();
  await post(H, '/__test/day?offset=1');
  await H.reload();
  await expect(H.getByTestId('daily')).toBeVisible();
  await H.getByTestId('daily').click();
  await expect(H.getByTestId('wallet')).toHaveText('20,000 chips');
  await shot(H, '22-daily-refill');

  // stats
  await H.getByTestId('open-stats').click();
  await expect(H.getByTestId('stats')).toContainText('Hands played');
  await shot(H, '23-stats');
  await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });

  // legal pages with draft banner
  for (const p of ['privacy', 'terms', 'refunds']) {
    await H.goto('/' + p);
    await expect(H.getByTestId('draft-banner')).toHaveText('Draft, not yet reviewed by a lawyer');
    await shot(H, `24-legal-${p}`);
  }
  await closePlayer(host);
  await k.finish();
});
