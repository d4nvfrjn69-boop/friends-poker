// Friends 5/6: three real friends at the table: Cy closes the tab and comes back, emote, quick-chat phrases, host lock + kick.
// Split out of the old friends.spec.ts (superseded/, not run). Step map: tests/e2e/FRIENDS-SPLIT-COVERAGE.md.
import { test, expect } from '@playwright/test';
import { join } from 'node:path';
import { checkQuickChatBubbles, checkQuickChatPicker } from './layout.ts';
import { createKit, openRoom, dealAndStartHand, pauseAndFinishHand, IPAD, PHONE, SHOTS, HIDE_RACE_TOAST } from './friends-kit.ts';

test('friends 5/6 reconnect and emotes: Cy reconnects, emote, quick chat (both sizes), host lock and kick', async ({ browser }) => {
  const k = createKit('5-reconnect-emotes');
  const { shot, closePlayer, shotsTaken, consoleErrors, watchResponses } = k;
  const { host, bee, cy, H, B, C } = await openRoom(browser, k, { cy: true });
  await dealAndStartHand(H, [H, B, C!]);
  await pauseAndFinishHand(H, [H, B, C!]);

  // reconnect: Cy closes the tab and reopens the table link
  const tableUrl = C!.url();
  await C!.close();
  await expect(H.getByTestId('seat-2')).toBeVisible();
  const C2 = await cy!.ctx.newPage();
  C2.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  watchResponses(C2);
  await C2.goto(tableUrl);
  await expect(C2.getByTestId('table-name')).toHaveText('Friday Felt');
  await expect(C2.getByTestId('my-cards')).toBeAttached();
  await expect(C2.getByTestId('stand')).toBeVisible();
  await shot(C2, '14-reconnected', false);

  // emote
  // watch for the float element from before the emote is sent, so a short-lived float is still recorded
  await H.evaluate(() => {
    (window as any).__emoteFloatSeen = document.querySelector('[data-testid="emote-float"]') !== null;
    new MutationObserver((records) => {
      for (const r of records)
        for (const n of Array.from(r.addedNodes))
          if (n instanceof Element && (n.matches('[data-testid="emote-float"]') || n.querySelector('[data-testid="emote-float"]'))) (window as any).__emoteFloatSeen = true;
    }).observe(document.body, { childList: true, subtree: true });
  });
  await B.getByTestId('emote-toggle').click();
  await B.getByTestId('emote-emote_cheer').click();
  // The 2.4 s float element is gone after a box stall, so the arrival is asserted on the client's emote counter
  // (data-emote-count / data-last-emote on .table-screen), which never goes down. The float element itself must
  // appear at least once (polled), which also covers a stall only if the float is still up when polling resumes.
  await expect(H.locator('.table-screen')).toHaveAttribute('data-emote-count', '1');
  await expect(H.locator('.table-screen')).toHaveAttribute('data-last-emote', 'emote_cheer');
  expect(await H.evaluate(() => (window as any).__emoteFloatSeen === true), 'the emote float element appeared').toBe(true);
  await H.screenshot({ path: join(SHOTS, '15-emote-1194x834.png'), style: HIDE_RACE_TOAST });
  shotsTaken.push('15-emote-1194x834.png');

  // quick-chat phrases: Bee sends "Nice hand"; the bubble shows near Bee's seat on the host's screen, at both sizes
  await expect(H.getByTestId('emote-float')).toBeHidden({ timeout: 6000 });
  await B.getByTestId('qc-toggle').click();
  await expect(B.getByTestId('qc-pop')).toBeVisible();
  await B.getByTestId('qc-qc_nice_hand').click();
  await expect(H.getByTestId('qc-bubble')).toHaveText('Nice hand');
  await expect(B.getByTestId('qc-bubble')).toHaveText('Nice hand');
  // Each bubble hides 6 s after it arrives. On slow CI runners the iPad screenshot (~2.3 s) pushed the phone check past
  // those 6 s ("no quick-chat bubble visible", gate 49570084005, 9 of 12 jobs). So both sizes are checked first, while the
  // bubble is up, and the screenshots are taken after the checks. The checks themselves are unchanged.
  // Gate 49588299148 (6 of 12 jobs, same message): even with the screenshots moved after the checks, the phone check ran last
  // and its DOM read started ~5.4 s after the bubble arrived. On the slow runner that read took 0.4-0.6 s, and the trace DOM
  // snapshots show the bubble still in the DOM just before that read (job 6 +7.56 s, job 2 +7.76 s after the send click) and
  // gone when the read returned (job 6 +7.86 s, job 2 +8.17 s): the 6 s ran out during the read. The phone layout is now
  // checked first, right after the bubble arrives, and the iPad layout second. Both sizes are still checked, same checks.
  for (const vp of [PHONE, IPAD]) {
    await checkQuickChatBubbles(H, 'quick-chat', vp);
  }
  for (const vp of [IPAD, PHONE]) {
    await H.setViewportSize(vp);
    await H.waitForTimeout(250);
    const file = `26-quick-chat-${vp.width}x${vp.height}.png`;
    await H.screenshot({ path: join(SHOTS, file), style: HIDE_RACE_TOAST });
    shotsTaken.push(file);
  }
  await H.setViewportSize(IPAD);
  // the bubble hides by itself
  await expect(H.getByTestId('qc-bubble')).toBeHidden({ timeout: 8000 });
  await closePlayer(bee); // Bee's part is over
  // the host's own phrase: bubble above the host's own name tag (bottom right), and the phrase picker open
  await H.getByTestId('qc-toggle').click();
  await expect(H.getByTestId('qc-pop')).toBeVisible();
  for (const vp of [IPAD, PHONE]) {
    await H.setViewportSize(vp);
    await H.waitForTimeout(200);
    await checkQuickChatPicker(H, 'quick-chat-picker', vp);
    const file = `27-quick-chat-picker-${vp.width}x${vp.height}.png`;
    await H.screenshot({ path: join(SHOTS, file), style: HIDE_RACE_TOAST });
    shotsTaken.push(file);
  }
  await H.setViewportSize(IPAD);
  await H.getByTestId('qc-qc_good_luck').click();
  await expect(H.getByTestId('qc-pop')).toBeHidden();
  await expect(H.getByTestId('qc-bubble')).toHaveText('Good luck');
  for (const vp of [IPAD, PHONE]) {
    await H.setViewportSize(vp);
    await H.waitForTimeout(250);
    await checkQuickChatBubbles(H, 'quick-chat-hero', vp);
    const file = `28-quick-chat-own-${vp.width}x${vp.height}.png`;
    await H.screenshot({ path: join(SHOTS, file), style: HIDE_RACE_TOAST });
    shotsTaken.push(file);
  }
  await H.setViewportSize(IPAD);

  // host lock + kick
  await H.goto(tableUrl);
  await H.getByTestId('menu').click();
  await H.getByTestId('host-open').click();
  await H.getByTestId('lock').check();
  await H.getByTestId('kick-Cy').click();
  await expect(C2.getByTestId('toast-error')).toContainText('The host removed you');
  await shot(H, '25-host-lock-kick');
  await closePlayer(cy!);
  await closePlayer(host);
  await k.finish();
});
