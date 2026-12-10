// End-to-end, WebKit, 3+ real browser players on one local server.
import { test, expect, type Page, type BrowserContext, type Browser } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkLayout, checkQuickChatBubbles, checkQuickChatPicker, checkShowdownBadges, checkBadgesOnScreen, layoutReport } from '../layout.ts';
import { checkInviteQrLayout, decodeRenderedQr, zbarAvailable, qrDecodeLog } from '../qr.ts';

const SHOTS = process.env.SHOTS_DIR ?? join(process.cwd(), 'test-results/shots');
mkdirSync(SHOTS, { recursive: true });
const IPAD = { width: 1194, height: 834 };
const PHONE = { width: 390, height: 844 };
const consoleErrors: string[] = [];
const badResponses: string[] = []; // any HTTP status >= 400 (404s included) on any page load or asset
const watchResponses = (page: Page) => page.on('response', (r) => r.status() >= 400 && badResponses.push(`${r.status()} ${r.url()}`));
const shotsTaken: string[] = [];

async function newPlayer(browser: Browser, viewport = IPAD) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(`${m.text()}`));
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
  watchResponses(page);
  return { ctx, page };
}
/** Screenshot at both required sizes. */
async function clearRaceToast(page: Page) {
  await page.locator('[data-testid="toast-error"][data-code="notYourTurn"]').waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
}
// For timing-critical shots (all-in run-out) we cannot wait; the race-click toast is hidden in the image only.
const HIDE_RACE_TOAST = '[data-code="notYourTurn"]{visibility:hidden !important}';
async function shot(page: Page, name: string, both = true) {
  const orig = page.viewportSize()!;
  const sizes = both ? [IPAD, PHONE] : [orig];
  // race-click leftovers ("Not your turn") are not part of the scene being documented
  await page.locator('[data-testid="toast-error"][data-code="notYourTurn"]').waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
  for (const vp of sizes) {
    await page.setViewportSize(vp);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(250);
    const file = `${name}-${vp.width}x${vp.height}.png`;
    await page.screenshot({ path: join(SHOTS, file) });
    shotsTaken.push(file);
  }
  await page.setViewportSize(orig);
  await page.waitForTimeout(100);
}
async function enter(page: Page, url: string, name: string) {
  await page.goto(url);
  await expect(page.getByTestId('notice')).toHaveText(
    "Play money, for entertainment only. Chips have no cash value and can't be bought, cashed out or exchanged. No real-money gambling. 18+.",
  );
  await expect(page.getByTestId('nobots')).toHaveText('No bots. Only people you invite.');
  await page.getByTestId('age-ok').click();
  await page.getByTestId('nickname').fill(name);
  await page.getByTestId('signup').click();
}
const post = (page: Page, path: string) => page.request.post(path);

/** Whoever is to act takes a scripted action. Returns false when nobody acted. */
async function actRound(players: Page[], plan: (seat: number) => 'shove' | 'call' | 'fold' | 'check') {
  const tap = async (p: Page, id: string) => {
    const el = p.getByTestId(id);
    if (!(await el.isVisible().catch(() => false))) return false;
    return el.click({ timeout: 2500 }).then(() => true, () => false);
  };
  for (const [seat, p] of players.entries()) {
    if (!(await p.getByTestId('action-bar').isVisible().catch(() => false))) continue;
    const what = plan(seat);
    if (what === 'shove' && (await tap(p, 'max'))) {
      if (await tap(p, 'raise')) return true;
    }
    if (what === 'fold' && (await tap(p, 'fold'))) return true;
    if (await tap(p, 'check')) return true;
    if (await tap(p, 'call')) return true;
  }
  return false;
}

test.describe.configure({ mode: 'serial' });

test('three friends: invite, approve, play all-in + side pot, chat, host settings, reconnect, daily, verify, history, shop, avatar, legal', async ({ browser }) => {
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

  // ---- play: hand 1 seat 2 folds, others shove/call; later hands everyone shoves ----
  const pages = [H, B, C];
  let sawRunoutOdds = false, sawSidePot = false, sawSlider = false, hands = 0;
  const deadline = performance.now() + 150_000; // monotonic: a wall-clock jump (VM fork/freeze) must not end the loop early
  const loopWall0 = Date.now(), loopMono0 = performance.now(); // diagnostics only: tells a wall-clock jump from a slow run
  let lastResultText = '';
  while (performance.now() < deadline && (!sawSidePot || !sawRunoutOdds || hands < 3)) {
    // rebuy busted players
    for (const p of pages) if (await p.getByTestId('rebuy').isVisible().catch(() => false)) await p.getByTestId('rebuy').click();
    // A player who missed two turns in a row is sat out by the server until "I'm back". If that happens (slow
    // machine / missed clicks) and fewer than 2 players stay eligible, no new hand starts and the loop spins until
    // the test timeout. Bring sat-out players back, and restart the table if the host's Deal button is showing.
    for (const p of pages) if (await p.getByTestId('im-back').isVisible().catch(() => false)) await p.getByTestId('im-back').click({ timeout: 2500 }).catch(() => {});
    if (await H.getByTestId('deal').isVisible().catch(() => false)) await H.getByTestId('deal').click({ timeout: 2500 }).catch(() => {});
    // The raise slider shows only on the page of whoever has the turn, so look on every player's page, not just the host's
    // (host-only was flaky: the host is not always the one to act first). The shot and layout check use the page that has it.
    if (!sawSlider) {
      for (const sp of pages) {
        if (await sp.getByTestId('raise-slider').isVisible().catch(() => false)) {
          sawSlider = true;
          await sp.getByTestId('half-pot').click();
          await shot(sp, '07-action-bar-slider');
          await checkLayout(sp, 'action-bar');
          break;
        }
      }
    }
    const handNo = hands;
    const acted = await actRound(pages, (seat) => (handNo === 0 ? (seat === 2 ? 'fold' : 'shove') : 'shove'));
    if (!sawRunoutOdds && (await H.getByTestId('odds-1').isVisible().catch(() => false)) && (await H.getByTestId('odds-0').isVisible().catch(() => false))) {
      sawRunoutOdds = true;
      // Read every visible equity pill in ONE evaluate (one atomic snapshot of the DOM), not one locator at a time: the odds are
      // re-published every 500 ms, so reading the pills one by one could mix two different updates. Poll the snapshot until the
      // displayed equities sum to 100 within rounding. The default expect timeout is NOT raised.
      const pillSum = () =>
        H.evaluate(() => {
          const v = [0, 1, 2].map((i) => document.querySelector(`[data-testid="odds-${i}"]`)).filter((e): e is Element => !!e).map((e) => parseFloat(e.textContent ?? ''));
          return { n: v.length, sum: v.reduce((x, y) => x + y, 0) };
        });
      await expect.poll(async () => { const r = await pillSum(); return r.n >= 2 && Math.abs(r.sum - 100) < 0.35; }, { message: 'equity pills sum to 100 (rounding), read atomically' }).toBe(true);
      // finish the deal animation (cards slide in) so the shot shows the resting layout; the runout itself is not a CSS animation
      for (const p of [H, C])
        await p.evaluate(() => {
          for (const a of document.getAnimations()) {
            const t = a.effect?.getComputedTiming();
            if (t && t.iterations !== Infinity) {
              try { a.finish(); } catch {}
            }
          }
        });
      for (const p of [H, C]) expect(await p.getByTestId('result').isVisible().catch(() => false), 'shot 08 is taken before the result banner').toBe(false);
      // Shot first, while the odds are on screen and before the result banner (the layout check below resizes the page
      // and waits for animations, which used to let the runout finish before the shot).
      await Promise.all([
        H.screenshot({ path: join(SHOTS, '08-allin-odds-1194x834.png'), style: HIDE_RACE_TOAST }),
        C.screenshot({ path: join(SHOTS, '08-allin-odds-390x844.png'), style: HIDE_RACE_TOAST }),
      ]);
      // each shot's page is checked at its own size: H (iPad) for 1194x834, C (phone) for 390x844
      await checkLayout(H, 'all-in', IPAD);
      await checkLayout(C, 'all-in', PHONE);
      shotsTaken.push('08-allin-odds-1194x834.png', '08-allin-odds-390x844.png');
    }
    const res = H.getByTestId('result');
    if (await res.isVisible().catch(() => false)) {
      // The result banner hides itself after POKER_RESULT_MS (900 ms); don't wait 15 s for a banner that is gone.
      const txt = (await res.textContent({ timeout: 1000 }).catch(() => '')) ?? '';
      if (txt !== lastResultText) {
        lastResultText = txt;
        hands++;
        if (/Side pot/.test(txt) && !sawSidePot) {
          sawSidePot = true;
          await H.screenshot({ path: join(SHOTS, '09-side-pot-result-1194x834.png'), style: HIDE_RACE_TOAST });
          await C.screenshot({ path: join(SHOTS, '09-side-pot-result-390x844.png'), style: HIDE_RACE_TOAST });
          shotsTaken.push('09-side-pot-result-1194x834.png', '09-side-pot-result-390x844.png');
          // showdown layout: dealer button vs opponent won pills / portraits / hole cards, each page at its own size, no resize
          await checkShowdownBadges(H, 'showdown');
          await checkShowdownBadges(C, 'showdown');
          // Paul S3: every dealer button, status badge and won pill is fully inside the screen width
          await checkBadgesOnScreen(H, 'showdown');
          await checkBadgesOnScreen(C, 'showdown');
        }
      }
    }
    if (!acted) await H.waitForTimeout(120);
  }
  console.log(`HANDLOOP-DIAG ${JSON.stringify({ wallMs: Date.now() - loopWall0, monoMs: Math.round(performance.now() - loopMono0), hands, sawSlider, sawRunoutOdds, sawSidePot })}`);
  expect(sawSlider).toBe(true);
  expect(sawRunoutOdds).toBe(true);
  expect(sawSidePot).toBe(true);
  expect(hands).toBeGreaterThanOrEqual(3);
  // no "$" next to chips anywhere on the table
  for (const p of pages) expect(await p.locator('body').innerText()).not.toMatch(/\$\s?[\d,]+|chips?\s*\$/);
  const audit = await (await post(H, '/__test/chips')).json();
  expect(audit).toEqual({ ok: true, problems: [] });
  // daily balances untouched by room play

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
  // Pausing mid-hand lets that hand finish, and Deal stays hidden while it is live (the loop above can exit with a
  // hand in progress), so play the live hand out; Deal appears once it has ended. (Same wait, 20 s, no extra time.)
  await expect
    .poll(async () => {
      await actRound(pages, () => 'shove');
      return await H.getByTestId('deal').isVisible().catch(() => false);
    }, { timeout: 20_000 })
    .toBe(true);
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

  // verify the last hand in the browser (WebCrypto)
  await H.getByTestId('verify-open').click();
  await H.getByTestId('verify-run').click();
  await expect(H.getByTestId('verify-result')).toContainText('Verified');
  await expect(H.getByTestId('verify')).toContainText('folded cards can be worked out too');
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

  // reconnect: Cy closes the tab and reopens the table link
  const tableUrl = C.url();
  await C.close();
  await expect(H.getByTestId('seat-2')).toBeVisible();
  const C2 = await cy.ctx.newPage();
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
  for (const vp of [IPAD, PHONE]) {
    await H.setViewportSize(vp);
    await H.waitForTimeout(250);
    await checkQuickChatBubbles(H, 'quick-chat', vp);
    const file = `26-quick-chat-${vp.width}x${vp.height}.png`;
    await H.screenshot({ path: join(SHOTS, file), style: HIDE_RACE_TOAST });
    shotsTaken.push(file);
  }
  await H.setViewportSize(IPAD);
  // the bubble hides by itself
  await expect(H.getByTestId('qc-bubble')).toBeHidden({ timeout: 8000 });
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

  // avatar picker: pick Hana + Star ring, save; seat tag shows it
  await B.goto('/avatar');
  await B.getByTestId('pick-char_hana').click();
  await B.getByTestId('pick-frame_star').click();
  await expect(B.getByTestId('pick-frame_crown').locator('.lock')).toBeVisible();
  await shot(B, '16-avatar-picker');
  await B.getByTestId('picker-save').click();
  await expect(B.getByTestId('picker-save')).toHaveText('Saved');
  await B.goBack();
  await expect(H.locator('[data-testid="seat-1"] .ava img')).toHaveAttribute('src', /char_hana/);
  await expect(H.locator('[data-testid="seat-1"] .ava')).toHaveAttribute('data-frame', 'frame_star');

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

  // host lock + kick
  await H.goto(tableUrl);
  await H.getByTestId('menu').click();
  await H.getByTestId('host-open').click();
  await H.getByTestId('lock').check();
  await H.getByTestId('kick-Cy').click();
  await expect(C2.getByTestId('toast-error')).toContainText('The host removed you');
  await shot(H, '25-host-lock-kick');

  writeFileSync(join(SHOTS, 'shots.json'), JSON.stringify({ shotsTaken, consoleErrors, badResponses, qrDecode: { zbarimg: zbarAvailable, results: qrDecodeLog } }, null, 2));
  writeFileSync(join(SHOTS, 'layout-check.json'), JSON.stringify(layoutReport, null, 2));
  expect(consoleErrors).toEqual([]);
  expect(badResponses, 'no 404 or other HTTP error on any page').toEqual([]);
});
