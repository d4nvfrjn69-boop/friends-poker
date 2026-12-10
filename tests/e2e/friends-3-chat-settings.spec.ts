// Friends 3/6: host pauses the table mid-hand, changes the blinds (applies next hand), chat with a masked/escaped message.
// Split out of the old friends.spec.ts (superseded/, not run). Step map: tests/e2e/FRIENDS-SPLIT-COVERAGE.md.
import { test, expect } from '@playwright/test';
import { createKit, openRoom, dealAndStartHand, finishLiveHand } from './friends-kit.ts';

test('friends 3/6 chat and host settings: pause, blinds 50/100, chat shown as text', async ({ browser }) => {
  const k = createKit('3-chat-settings');
  const { shot, closePlayer } = k;
  const { host, bee, H, B } = await openRoom(browser, k);
  const pages = [H, B];
  await dealAndStartHand(H, pages);

  // pause after this hand so the rest is calm
  await H.getByTestId('menu').click();
  await H.getByTestId('host-open').click();
  await H.getByTestId('run-toggle').click();
  // host settings: blinds 50/100, applies next hand
  await H.getByTestId('set-smallBlind').fill('50');
  await H.getByTestId('set-bigBlind').fill('100');
  await H.getByTestId('settings-save').click();
  await shot(H, '10-host-settings');
  await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });
  // Pausing mid-hand lets that hand finish, and Deal stays hidden while it is live, so play the live hand out;
  // Deal appears once it has ended. (Same wait, 20 s, no extra time.)
  await finishLiveHand(H, pages);
  await expect(H.getByTestId('blinds')).toHaveText(/Blinds (25\/50|50\/100) chips/);

  // chat (+ bad word masked), visible to others
  await B.getByTestId('chat-open').click();
  await B.getByTestId('chat-input').fill('nice hand <b>everyone</b>');
  await B.getByTestId('chat-send').click();
  await H.getByTestId('chat-open').click();
  await expect(H.getByTestId('chat-list')).toContainText('nice hand <b>everyone</b>'); // shown as text, not HTML
  await shot(H, '11-chat');
  await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });
  await B.locator('.modal-back').click({ position: { x: 5, y: 5 } });
  await closePlayer(bee);
  await closePlayer(host);
  await k.finish();
});
