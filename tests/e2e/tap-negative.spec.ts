import { test, expect } from '@playwright/test';
import { createKit, openRoom, tapAction } from './friends-kit.ts';

// Negative check for tapAction (friends-kit): a click that really fails must fail the test, not be turned into false or
// mistaken for a landed action. A disabled, visible Call button can never be clicked, and the state does not change.
test('tapAction fails loudly when the click really fails (disabled Call button)', async ({ browser }) => {
  test.setTimeout(90_000);
  const k = createKit('tap-negative');
  const { H, B, C } = await openRoom(browser, k, { cy: true });
  await H.getByTestId('deal').click();
  const pages = [H, B, C!];
  let target: (typeof pages)[number] | null = null;
  for (let i = 0; i < 80 && !target; i++) {
    for (const p of pages) if (await p.getByTestId('call').isVisible().catch(() => false)) { target = p; break; }
    if (!target) await H.waitForTimeout(250);
  }
  expect(target, 'someone faces a bet').not.toBeNull();
  const call = target!.getByTestId('call');
  await call.evaluate((b) => ((b as HTMLButtonElement).disabled = true));
  await expect(call).toBeDisabled();
  const err = await tapAction(target!, 'call').then(() => null, (e) => e as Error);
  expect(err, 'a disabled Call must make tapAction throw').not.toBeNull();
  expect(String(err!.message)).toContain('tap call: click failed and the action did not land');
  await expect(call, 'the disabled Call did not land').toBeVisible();
  // A button that is not shown is "not offered", not a failed click: returns false without throwing.
  expect(await tapAction(target!, 'no-such-button')).toBe(false);
});
