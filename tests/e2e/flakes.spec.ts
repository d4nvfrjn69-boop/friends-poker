// Regression tests for two e2e flakes found with the server trace (qa-runs/flake-1209-0104):
//  1. a client whose socket dropped and reconnected was never put back into the table's connections (no table updates,
//     actions rejected), so a hand could not be played and a kick toast never arrived;
//  2. the test paused the table while a hand was still live and then waited for the host's Deal button, which only shows
//     when no hand is live.
import { test, expect, type Page, type Browser } from '@playwright/test';

// Close every browser.newContext() after each test so background tables do not keep animating
// across specs in the same --workers=1 WebKit process (gate 50374309229: 7 leaked contexts
// starved frame-timings 1194x834).
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close().catch(() => {})));
});

async function newPlayer(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1194, height: 834 } });
  return { ctx, page: await ctx.newPage() };
}
async function enter(page: Page, url: string, name: string) {
  await page.goto(url);
  await page.getByTestId('age-ok').click();
  await page.getByTestId('nickname').fill(name);
  await page.getByTestId('signup').click();
}
async function actRound(players: Page[]) {
  const tap = async (p: Page, id: string) => {
    const el = p.getByTestId(id);
    if (!(await el.isVisible().catch(() => false))) return false;
    return el.click({ timeout: 2500 }).then(() => true, () => false);
  };
  for (const p of players) {
    if (!(await p.getByTestId('action-bar').isVisible().catch(() => false))) continue;
    if ((await tap(p, 'max')) && (await tap(p, 'raise'))) return true;
    if (await tap(p, 'check')) return true;
    if (await tap(p, 'call')) return true;
  }
  return false;
}

/** Host Ace + Bee at one table, both seated, hand 1 dealt. */
async function twoAtATable(browser: Browser) {
  const host = await newPlayer(browser);
  const bee = await newPlayer(browser);
  const H = host.page, B = bee.page;
  await H.goto('/');
  await H.getByTestId('age-ok').click();
  await H.getByTestId('nickname').fill('Ace');
  await H.getByTestId('signup').click();
  await H.getByTestId('create').click();
  await expect(H.getByTestId('table-name')).toBeVisible();
  await H.getByTestId('menu').click();
  await H.getByTestId('invite-open').click();
  const link = await H.getByTestId('invite-link').inputValue();
  await H.keyboard.press('Escape');
  await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });
  await enter(B, link, 'Bee');
  await H.getByTestId('menu').click();
  await H.getByTestId('host-open').click();
  await H.getByTestId('approve-Bee').click();
  await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });
  await expect(B.getByTestId('table-name')).toBeVisible();
  await H.getByTestId('sit-0').click();
  await B.getByTestId('sit-1').click();
  await expect(H.getByTestId('stack-1')).toBeVisible();
  const tableId = H.url().split('/t/')[1];
  return { H, B, tableId };
}
const roomConns = async (page: Page, id: string) => (await (await page.request.post(`/__test/room-conns?id=${id}`)).json()) as { count: number; players: string[] };

test('reconnect: after the network drops, both players are back in the table and see updates', async ({ browser }) => {
  const { H, B, tableId } = await twoAtATable(browser);
  await H.getByTestId('deal').click();
  await expect(B.getByTestId('my-cards')).toBeAttached();
  expect((await roomConns(H, tableId)).count).toBe(2);

  // every socket is closed by the server; the clients reconnect on their own
  expect((await (await H.request.post('/__test/drop-sockets')).json()).dropped).toBeGreaterThanOrEqual(2);

  // ws.close() finishes the close handshake later, so right after drop-sockets the old sockets can still be counted.
  // (siglog loop run 7: the poll saw 2 at once, the host's chat went to a closing socket and was lost.)
  // Condition 1: the drop really happened, the table has no connections left.
  await expect.poll(async () => (await roomConns(H, tableId)).count, { timeout: 20_000, message: 'the dropped sockets must leave the table connections' }).toBe(0);
  // Condition 2: the server again has both players' sockets in the table (no fixed wait; the test timeout is the limit)
  await expect.poll(async () => (await roomConns(H, tableId)).count, { timeout: 20_000, message: 'both players must be back in the table connections' }).toBe(2);
  // Condition 3: both pages show they are connected again (no Reconnecting banner) before the host sends chat.
  for (const p of [H, B]) await expect(p.locator('.conn-banner')).toHaveCount(0);

  // and the table is live for them: a chat from the host reaches Bee, and the hand can be played to the end
  await H.getByTestId('chat-open').click();
  await H.getByTestId('chat-input').fill('still here');
  await H.getByTestId('chat-send').click();
  await B.getByTestId('chat-open').click();
  await expect(B.getByTestId('chat-list')).toContainText('still here');
  await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });
  await B.locator('.modal-back').click({ position: { x: 5, y: 5 } });
  const t0 = performance.now();
  while (performance.now() - t0 < 60_000 && !(await H.getByTestId('result').isVisible().catch(() => false))) {
    if (!(await actRound([H, B]))) await H.waitForTimeout(120);
  }
  await expect(H.getByTestId('result')).toBeVisible();
});

test('pause mid-hand: the Deal button only shows once the live hand has ended', async ({ browser }) => {
  const { H, B } = await twoAtATable(browser);
  await H.getByTestId('deal').click();
  // the hand is live once somebody has the move (heads-up: Fold is offered to whoever is to act)
  await expect.poll(async () => (await H.getByTestId('fold').count()) + (await B.getByTestId('fold').count())).toBeGreaterThan(0);
  await H.getByTestId('menu').click();
  await H.getByTestId('host-open').click();
  await H.getByTestId('run-toggle').click(); // pause while the hand is live
  await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });
  // the hand is still live: no Deal button yet, and nothing will end it unless someone plays
  await expect(H.getByTestId('deal')).toHaveCount(0);
  await H.waitForTimeout(1500);
  await expect(H.getByTestId('deal')).toHaveCount(0);
  // play it out (condition: Deal visible)
  const t0 = performance.now();
  while (performance.now() - t0 < 60_000 && !(await H.getByTestId('deal').isVisible().catch(() => false))) {
    if (!(await actRound([H, B]))) await H.waitForTimeout(120);
  }
  await expect(H.getByTestId('deal')).toBeVisible();
});
