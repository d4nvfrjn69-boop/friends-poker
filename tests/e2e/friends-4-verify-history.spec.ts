// Friends 4/6: after a played hand: verify it in the browser (WebCrypto), download the hand history.
// Split out of the old friends.spec.ts (superseded/, not run). Step map: tests/e2e/FRIENDS-SPLIT-COVERAGE.md.
import { test, expect } from '@playwright/test';
import { createKit, openRoom, dealAndStartHand, pauseAndFinishHand } from './friends-kit.ts';

test('friends 4/6 verify and history: verify the last hand in the browser, download the history', async ({ browser }) => {
  const k = createKit('4-verify-history');
  const { shot, closePlayer } = k;
  const { host, bee, H, B } = await openRoom(browser, k);
  await dealAndStartHand(H, [H, B]);
  await pauseAndFinishHand(H, [H, B]);
  // the second friend is not needed any more
  await closePlayer(bee);

  // verify the last hand in the browser (WebCrypto)
  await H.getByTestId('verify-open').click();
  await H.getByTestId('verify-run').click();
  await expect(H.getByTestId('verify-result')).toContainText('Verified');
  await expect(H.getByTestId('verify')).toContainText('does not prove the shuffle itself was fair');
  await expect(H.getByTestId('verify')).not.toContainText('folded cards can be worked out too');
  await shot(H, '12-verify');
  await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });

  // history download
  await H.getByTestId('menu').click();
  await H.getByTestId('history-open').click();
  const dl = H.waitForEvent('download');
  await H.getByTestId('history-download').click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/^hands-.*\.txt$/);
  await shot(H, '13-history');
  await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });
  await closePlayer(host);
  await k.finish();
});
