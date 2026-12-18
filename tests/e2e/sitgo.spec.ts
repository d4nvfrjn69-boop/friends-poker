// Sit & Go end to end (WebKit): create, invite, seat, start when full, blinds level up, play to a finish, places, finish screen.
// Server runs with POKER_SNG_LEVEL_MS=8000 (test config; the default is 4 minutes). No timeout is raised.
import { test, expect, type Page, type Browser } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkLayout, layoutReport } from './layout.ts';
import { SNG_LEVELS } from '../../shared/sitgo.ts';
import { S } from '../../shared/strings.ts';

// Close every browser.newContext() after each test so background tables do not keep animating
// across specs in the same --workers=1 WebKit process (gate 50374309229: 7 leaked contexts
// starved frame-timings 1194x834).
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close().catch(() => {})));
});

const SHOTS = process.env.SHOTS_DIR ?? join(process.cwd(), 'test-results/shots');
mkdirSync(SHOTS, { recursive: true });
const IPAD = { width: 1194, height: 834 };
const PHONE = { width: 390, height: 844 };
const consoleErrors: string[] = [];
const badResponses: string[] = [];

async function newPlayer(browser: Browser, viewport = IPAD) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
  page.on('response', (r) => r.status() >= 400 && badResponses.push(`${r.status()} ${r.url()}`));
  return page;
}
async function shot(page: Page, name: string) {
  const orig = page.viewportSize()!;
  for (const vp of [IPAD, PHONE]) {
    await page.setViewportSize(vp);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(250);
    await page.screenshot({ path: join(SHOTS, `${name}-${vp.width}x${vp.height}.png`) });
  }
  await page.setViewportSize(orig);
  await page.waitForTimeout(100);
}
async function enter(page: Page, url: string, name: string) {
  await page.goto(url);
  await page.getByTestId('age-ok').click();
  await page.getByTestId('nickname').fill(name);
  await page.getByTestId('signup').click();
}
async function tap(p: Page, id: string) {
  const el = p.getByTestId(id);
  if (!(await el.isVisible().catch(() => false))) return false;
  return el.click({ timeout: 2500 }).then(() => true, () => false);
}
/** Whoever is to act shoves (or calls / checks); players in `folders` fold instead. */
async function actRound(players: Page[], folders: Page[] = []) {
  for (const p of players) {
    if (!(await p.getByTestId('action-bar').isVisible().catch(() => false))) continue;
    if (folders.includes(p) && (await tap(p, 'fold'))) return true;
    if ((await tap(p, 'max')) && (await tap(p, 'raise'))) return true;
    if (await tap(p, 'check')) return true;
    if (await tap(p, 'call')) return true;
  }
  return false;
}

test('Sit & Go: 3 friends, table chips only (daily chips never change), play to a finish, places, finish screen, reconnect', async ({ browser }) => {
  const H = await newPlayer(browser);
  const B = await newPlayer(browser);
  const C = await newPlayer(browser, PHONE);
  const pages = [H, B, C];

  // host signs up and creates a private Sit & Go from the lobby
  await enter(H, '/', 'Ace');
  await expect(H.getByTestId('wallet')).toHaveText('10,000 chips');
  await expect(H.getByTestId('sng-create-panel')).toBeVisible();
  await H.getByTestId('sng-name-input').fill('Friday Go');
  await H.getByTestId('sng-seats').selectOption('3');
  await expect(H.getByTestId('sng-entry')).toHaveCount(0); // no entry choice: nothing is staked
  await shot(H, '29-sitgo-create');
  await H.getByTestId('sng-create').click();
  await expect(H.getByTestId('table-name')).toHaveText('Friday Go');
  await expect(H.getByTestId('sng-stack-line')).toHaveText('Everyone starts with 3,000 table chips');
  await expect(H.getByTestId('sng-table-chips-note')).toHaveText(S.sng.tableChipsNote);
  await expect(H.getByTestId('sng-prizes')).toHaveCount(0);
  await expect(H.getByText('Waiting for players: 0 of 3 seated. It starts when the table is full.')).toBeVisible();
  // host tools: fixed settings, no pause/end buttons
  await H.getByTestId('menu').click();
  await expect(H.getByTestId('sng-cancel')).toBeVisible();
  await H.getByTestId('invite-open').click();
  const link = await H.getByTestId('invite-link').inputValue();
  await H.keyboard.press('Escape');
  await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });

  // friends join by link, host approves
  await enter(B, link, 'Bee');
  await expect(B.getByText('Request sent. Waiting for the host to approve you.')).toBeVisible();
  await enter(C, link, 'Cy');
  await expect(C.getByText('Request sent. Waiting for the host to approve you.')).toBeVisible();
  await H.getByTestId('menu').click();
  await H.getByTestId('host-open').click();
  await expect(H.getByTestId('sng-fixed-note')).toBeVisible();
  await expect(H.getByTestId('settings-save')).toHaveCount(0);
  await H.getByTestId('approve-Bee').click();
  await H.getByTestId('approve-Cy').click();
  await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });
  await expect(B.getByTestId('table-name')).toHaveText('Friday Go');
  await expect(C.getByTestId('table-name')).toHaveText('Friday Go');

  // seat the host and one friend: nothing starts until the table is full; the daily wallets do not change
  await H.getByTestId('sit-0').click();
  await B.getByTestId('sit-1').click();
  await expect(H.getByText('Waiting for players: 2 of 3 seated. It starts when the table is full.')).toBeVisible();
  await expect(H.getByTestId('stack-0')).toHaveText('3,000 room chips');
  await shot(H, '30-sitgo-waiting');
  await checkLayout(H, 'sitgo-waiting');
  await expect(H.getByTestId('stand')).toBeVisible(); // before the start a player may give up the seat
  await expect(H.getByTestId('rebuy')).toHaveCount(0);
  // the last seat fills the table: the Sit & Go starts by itself (no deal button)
  await C.getByTestId('sit-2').click();
  await expect(H.getByTestId('deal')).toHaveCount(0);
  await expect(H.getByTestId('sng-level')).toHaveText('Level 1 of 10');
  await expect(H.getByTestId('sng-blinds')).toHaveText('Blinds 25/50');
  await expect(H.getByTestId('sng-left')).toHaveText('3 of 3 left');
  await expect(H.getByTestId('blinds')).toHaveText('Blinds 25/50 chips');
  await expect(H.getByTestId('my-cards')).toBeVisible();
  await expect(C.getByTestId('my-cards')).toBeVisible();
  await expect(H.getByTestId('sng-next')).toContainText(/^Next 50\/100 in \d+:\d\d$/);
  await shot(H, '31-sitgo-running');
  await checkLayout(H, 'sitgo-running');
  await checkLayout(C, 'sitgo-running');

  // a phone that reloads (iOS reconnect) gets a fresh table copy with the Sit & Go state
  await C.reload();
  await expect(C.getByTestId('sng-bar')).toBeVisible();
  await expect(C.getByTestId('sng-left')).toHaveText('3 of 3 left');
  await expect(C.getByTestId('my-cards')).toBeVisible();

  // nobody acts: the server clock raises the blinds by itself
  // Stall-safe: a level lasts only 8 s in this test config, so on a slow or stalled machine the page can already be on level 3+ by the
  // time this line runs. Do not wait for "exactly level 2" (it never comes back); wait for ANY raised level and check, in one atomic
  // read of the page, that the blinds shown belong to the level shown (fixed table in shared/sitgo.ts). The timeout is unchanged.
  await expect
    .poll(
      async () => {
        const r = await H.evaluate(() => ({
          level: document.querySelector('[data-testid="sng-level"]')?.textContent ?? '',
          blinds: document.querySelector('[data-testid="sng-blinds"]')?.textContent ?? '',
        }));
        const lv = /^Level (\d+) of 10$/.exec(r.level.trim());
        if (!lv || Number(lv[1]) < 2) return 'waiting for a level above 1: ' + r.level;
        const L = SNG_LEVELS[Number(lv[1]) - 1];
        return r.blinds.trim() === `Blinds ${L.sb.toLocaleString("en-US")}/${L.bb.toLocaleString("en-US")}` ? 'ok' : `level ${lv[1]} shows "${r.blinds}", table says ${L.sb}/${L.bb}`;
      },
      { message: 'blinds level raised by the server clock, blinds match the level', timeout: 20_000 },
    )
    .toBe('ok');
  await shot(H, '32-sitgo-level-up');

  // play: the phone folds until the first player is out (so exactly one player busts in that hand), then everybody shoves to the end
  let shotOut = false;
  const deadline = performance.now() + 150_000; // monotonic: a wall-clock jump (VM fork/freeze) must not end the loop early
  while (performance.now() < deadline) {
    if (await H.getByTestId('sng-finish').isVisible().catch(() => false)) break;
    if (!shotOut)
      for (const p of pages)
        if (await p.getByTestId('sng-out').isVisible().catch(() => false)) {
          await expect(p.getByTestId('sng-out')).toContainText(/You finished 3rd\. You are out\./);
          await expect(p.getByTestId('rebuy')).toHaveCount(0);
          await expect(p.getByTestId('stand')).toHaveCount(0);
          await expect(p.getByTestId('sng-left')).toHaveText('2 of 3 left');
          await shot(p, '33-sitgo-out');
          await checkLayout(p, 'sitgo-out');
          shotOut = true;
          break;
        }
    await actRound(pages, shotOut ? [] : [C]);
    await H.waitForTimeout(100);
  }
  for (const p of pages) await expect(p.getByTestId('sng-finish')).toBeVisible();
  expect(shotOut, 'saw the "You finished" bar for a busted player before the end').toBe(true);

  // finish screen: exactly one 1st, 2nd and 3rd; no prize or chip amount anywhere
  const you = await Promise.all(pages.map(async (p) => (await p.getByTestId('sng-you').textContent())!.trim()));
  expect(you.slice().sort()).toEqual(['You finished 1st', 'You finished 2nd', 'You finished 3rd']);
  const winnerIdx = you.indexOf('You finished 1st');
  await expect(pages[winnerIdx].getByTestId('sng-my-prize')).toHaveCount(0);
  await expect(H.getByTestId('sng-result-note')).toHaveText(S.sng.resultNote);
  for (const n of [1, 2, 3]) await expect(H.getByTestId(`sng-place-${n}`)).not.toContainText('chips');
  // cosmetic awards (profile badges): 1st gets the trophy, 2nd the badge (3 players: no 3rd-place badge); the art loads from the manifest
  const placeOf = (s: string) => Number(s.replace(/\D/g, ''));
  for (const [i, p] of pages.entries()) {
    const place = placeOf(you[i]);
    if (place === 3) await expect(p.getByTestId('sng-my-award')).toHaveCount(0);
    else {
      const name = place === 1 ? S.sng.awardName.trophy1 : S.sng.awardName.badge2;
      await expect(p.getByTestId('sng-my-award')).toContainText(S.sng.youEarned(name));
      await expect(p.getByTestId('sng-my-award')).not.toContainText(/chip/i);
      const img = p.getByTestId('sng-my-award').locator('img');
      await expect(img).toHaveAttribute('alt', name);
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBeGreaterThan(0);
    }
  }
  await expect(H.getByTestId('sng-place-1').getByTestId('award-img-trophy1')).toBeVisible();
  await expect(H.getByTestId('sng-place-2').getByTestId('award-img-badge2')).toBeVisible();
  await expect(H.getByTestId('sng-place-3').locator('img')).toHaveCount(0);
  await shot(pages[winnerIdx], '34-sitgo-finish');
  for (const p of pages) await expect(p.getByText(/rebuy|re-entry|\$/i)).toHaveCount(0);

  // back in the lobby: every daily wallet is exactly where it started, winner and losers alike
  for (const p of pages) {
    await p.getByTestId('sng-back').click();
    await expect(p.getByTestId('wallet')).toHaveText('10,000 chips');
  }
  // the profile (lobby card) shows the profile badges: trophy for the winner, badge for 2nd, nothing yet for 3rd
  for (const [i, p] of pages.entries()) {
    const place = placeOf(you[i]);
    if (place === 3) await expect(p.getByTestId('profile-badges')).toHaveCount(0);
    else {
      await expect(p.getByTestId('profile-badges')).toContainText(S.sng.awardsTitle);
      await expect(p.getByTestId(place === 1 ? 'profile-badge-trophy1' : 'profile-badge-badge2')).toContainText(S.sng.awardCount(1));
      await expect(p.getByTestId('profile-badges')).not.toContainText(/chip/i);
    }
  }
  await shot(pages[winnerIdx], '35b-sitgo-profile-badges');

  writeFileSync(join(SHOTS, 'layout-check-sitgo.json'), JSON.stringify(layoutReport.filter((r) => r.state.startsWith('sitgo')), null, 2));
  expect(consoleErrors, 'no console errors').toEqual([]);
  expect(badResponses, 'no HTTP >= 400').toEqual([]);
});
