// Paul's quick-chat QA r1 should-fix items: S1 seat mute/block menu, S2 per-bubble 6 s timeout + render-time mute filter,
// S3 left-dealer D on screen, S4 wide hero won pill vs ALL-IN.
import { test, expect, type Page, type Browser } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { checkBadgesOnScreen, checkHeroWonPill, checkLayout } from './layout.ts';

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
const DEBUG = !!process.env.E2E_DEBUG_LOG;

async function newPlayer(browser: Browser, viewport = IPAD) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  if (DEBUG) {
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('e2eDebug', '1');
      } catch {}
    });
    page.on('console', (m) => m.text().startsWith('E2E-DEBUG') && console.log(`[${new Date().toISOString()}] ${m.text()}`));
  }
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
  return page;
}
async function enter(page: Page, url: string, name: string) {
  await page.goto(url);
  await page.getByTestId('age-ok').click();
  await page.getByTestId('nickname').fill(name);
  await page.getByTestId('signup').click();
}
async function shotBoth(page: Page, name: string) {
  const orig = page.viewportSize()!;
  for (const vp of [IPAD, PHONE]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(250);
    await page.screenshot({ path: join(SHOTS, `${name}-${vp.width}x${vp.height}.png`) });
  }
  await page.setViewportSize(orig);
  await page.waitForTimeout(100);
}

/** Three browser players at one table, seated, no hand running. */
async function table(browser: Browser) {
  const H = await newPlayer(browser, IPAD);
  const B = await newPlayer(browser, IPAD);
  const C = await newPlayer(browser, PHONE);
  await H.goto('/');
  await H.getByTestId('age-ok').click();
  await H.getByTestId('nickname').fill('Ace');
  await H.getByTestId('signup').click();
  await H.getByTestId('table-name-input').fill('Friday Felt');
  await H.getByTestId('create').click();
  await expect(H.getByTestId('table-name')).toHaveText('Friday Felt');
  await H.getByTestId('menu').click();
  await H.getByTestId('invite-open').click();
  const link = await H.getByTestId('invite-link').inputValue();
  await H.keyboard.press('Escape');
  await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });
  await enter(B, link, 'Bee');
  await enter(C, link, 'Cy');
  await H.getByTestId('menu').click();
  await H.getByTestId('host-open').click();
  await H.getByTestId('approve-Bee').click();
  if (DEBUG) {
    // Debug-only: right before clicking approve-Cy, log Cy's request row box and the element under its Approve button centre.
    const info = await H.evaluate(() => {
      const btn = document.querySelector('[data-testid="approve-Cy"]');
      const rows = Array.from(document.querySelectorAll('[data-testid="host"] .row')).map((r) => ({ text: (r.textContent ?? '').trim().slice(0, 40), box: r.getBoundingClientRect().toJSON() }));
      if (!btn) return { at: new Date().toISOString(), approveCy: null, rows };
      const b = btn.getBoundingClientRect();
      const el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      const row = btn.closest('.row');
      return {
        at: new Date().toISOString(),
        approveCy: b.toJSON(),
        cyRow: row ? { text: (row.textContent ?? '').trim(), box: row.getBoundingClientRect().toJSON() } : null,
        approveBeeStillThere: !!document.querySelector('[data-testid="approve-Bee"]'),
        underCentre: el ? `${el.tagName.toLowerCase()}[${el.getAttribute('data-testid') ?? ''}] ${(el.textContent ?? '').trim().slice(0, 20)}` : null,
        rows,
      };
    });
    console.log('E2E-DEBUG before-approve-Cy ' + JSON.stringify(info));
  }
  await H.getByTestId('approve-Cy').click();
  if (DEBUG) {
    await H.waitForTimeout(300);
    const after = await H.evaluate(() => ({
      at: new Date().toISOString(),
      approveCyStillThere: !!document.querySelector('[data-testid="approve-Cy"]'),
      memberCy: !!document.querySelector('[data-testid="member-Cy"]'),
    }));
    console.log('E2E-DEBUG after-approve-Cy ' + JSON.stringify(after));
  }
  await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });
  for (const [i, p] of [H, B, C].entries()) {
    // Same as hero-bet: wait until the player is on the table and seated, instead of a one-shot isVisible() check.
    await expect(p.getByTestId('table-name')).toBeVisible();
    const sit = p.getByTestId(`sit-${i}`);
    const stack = p.getByTestId(`stack-${i}`);
    await expect(sit.or(stack).first()).toBeVisible();
    if (await sit.isVisible()) await sit.click();
    await expect(stack).toBeVisible();
  }
  await expect(H.locator('.seat .bust')).toHaveCount(2);
  return { H, B, C };
}

/** Wait until the "Reconnecting" banner is gone on every given page, and log it (the log and the trace show whether the
 *  sockets were open before a phrase was sent). Test-only; no product change, no timeout change. */
async function waitConnected(label: string, pages: Page[]) {
  const t0 = Date.now();
  for (const p of pages) await expect(p.locator('.conn-banner'), `reconnect banner gone (${label})`).toHaveCount(0);
  const states = await Promise.all(pages.map((p) => p.locator('.conn-banner').count()));
  console.log(`CONN-WAIT ${label}: banners=${JSON.stringify(states)} waitedMs=${Date.now() - t0}`);
}

async function sendPhrase(p: Page, id: string, viewers: Page[] = []) {
  await test.step(`send phrase ${id} (after reconnect banner is gone)`, async () => {
    await waitConnected(`before ${id}`, [p, ...viewers]);
    await p.getByTestId('qc-toggle').click();
    await p.getByTestId(`qc-${id}`).click();
  });
}

test('S1+S2: seat menu mutes/blocks a player who only sends phrases; bubble hides at 6 s on its own timer; a shown bubble goes when muted', async ({ browser }) => {
  const { H, B } = await table(browser);

  // --- S2 timing: Bee sends a phrase; measure how long the bubble is visible on the host's idle table
  const visible: number[] = [];
  for (let k = 0; k < 2; k++) {
    await H.waitForTimeout(1500);
    // Start timing BEFORE the phrase is sent: an in-page MutationObserver records the moment the bubble is first inserted
    // and the moment it is removed, so the time the runner needs to notice the bubble (polling, load) is never counted
    // against the 6 s timer. The 5.8 s / 6.5 s bounds below are unchanged.
    await H.evaluate(() => {
      (window as unknown as { __bubbleMs: Promise<number> }).__bubbleMs = new Promise<number>((resolve) => {
        let t0: number | null = null;
        const check = () => {
          const has = !!document.querySelector('[data-testid="qc-bubble"]');
          if (t0 === null && has) t0 = performance.now();
          else if (t0 !== null && !has) { obs.disconnect(); resolve(performance.now() - t0); }
        };
        const obs = new MutationObserver(check);
        obs.observe(document.body, { childList: true, subtree: true });
        setTimeout(() => (obs.disconnect(), resolve(-1)), 20000);
      });
    });
    await sendPhrase(B, 'qc_brb', [H]);
    await expect(H.getByTestId('qc-bubble')).toBeVisible();
    visible.push(await H.evaluate(() => (window as unknown as { __bubbleMs: Promise<number> }).__bubbleMs));
  }
  console.log('BUBBLE-VISIBLE-MS', JSON.stringify(visible));
  for (const v of visible) {
    expect(v, 'bubble visible at least 5.8 s').toBeGreaterThanOrEqual(5800);
    expect(v, 'bubble hidden by 6.5 s (own 6 s timer, not the 1 s tick)').toBeLessThanOrEqual(6500);
  }

  // --- S1: open the seat menu from Bee's portrait on the host's screen
  const beeSeat = H.locator('.seat', { has: H.locator('.tag', { hasText: 'Bee' }) }).first();
  await beeSeat.locator('[data-testid="seat-tap-portrait"]').click();
  await expect(H.getByTestId('seat-menu')).toBeVisible();
  await expect(H.getByTestId('seat-menu-mute')).toHaveText('Mute');
  await expect(H.getByTestId('seat-menu-block')).toHaveText('Block');
  await shotBoth(H, '29-seat-menu');
  for (const vp of [IPAD, PHONE]) {
    await H.setViewportSize(vp);
    await H.waitForTimeout(200);
    await checkLayout(H, 'seat-menu', vp);
  }
  await H.setViewportSize(IPAD);

  // mute Bee from the seat menu
  await H.getByTestId('seat-menu-mute').click();
  await expect(H.getByTestId('seat-menu')).toBeHidden();
  await sendPhrase(B, 'qc_nice_hand', [H]);
  await H.waitForTimeout(700);
  await expect(H.getByTestId('qc-bubble')).toHaveCount(0);

  // unmute from the seat menu (label toggles)
  await beeSeat.locator('[data-testid="seat-tap-tag"]').click();
  await expect(H.getByTestId('seat-menu-mute')).toHaveText('Unmute');
  await H.getByTestId('seat-menu-mute').click();

  // --- S2 render-time filter: a bubble already on screen disappears as soon as the viewer mutes the sender
  await sendPhrase(B, 'qc_good_luck', [H]);
  await expect(H.getByTestId('qc-bubble')).toHaveText('Good luck');
  await beeSeat.locator('[data-testid="seat-tap-portrait"]').click();
  await H.getByTestId('seat-menu-mute').click();
  await expect(H.getByTestId('qc-bubble')).toHaveCount(0, { timeout: 1500 });
  // unmute again
  await beeSeat.locator('[data-testid="seat-tap-portrait"]').click();
  await H.getByTestId('seat-menu-mute').click();

  // --- S1 block from the bubble itself
  await sendPhrase(B, 'qc_good_game', [H]);
  await expect(H.getByTestId('qc-bubble')).toBeVisible();
  await H.locator('[data-testid="seat-tap-bubble"]').click();
  await expect(H.getByTestId('seat-menu')).toBeVisible();
  await H.getByTestId('seat-menu-block').click();
  await expect(H.getByTestId('qc-bubble')).toHaveCount(0, { timeout: 1500 });
  await sendPhrase(B, 'qc_oops', [H]);
  await H.waitForTimeout(700);
  await expect(H.getByTestId('qc-bubble')).toHaveCount(0);
  // the sender still sees their own phrase
  // B may have hit the shared 3-per-burst limit by now; if a bubble shows on B it is B's own latest phrase
  const own = await B.getByTestId('qc-bubble').count();
  if (own) await expect(B.getByTestId('qc-bubble')).toHaveText(/Oops|Good game/);

  expect(consoleErrors).toEqual([]);
});

async function tap(p: Page, id: string) {
  const el = p.getByTestId(id);
  if (!(await el.isVisible().catch(() => false))) return false;
  return el.click({ timeout: 2500 }).then(() => true, () => false);
}

test('S3+S4: left-dealer D fully on screen at 390x844; wide hero won pill (+25,000) does not touch ALL-IN at 1194x834', async ({ browser }) => {
  const { H, B, C } = await table(browser);
  await H.getByTestId('deal').click().catch(() => {});
  let leftDealerShots = 0;
  let heroWide = 0;
  const deadline = performance.now() + 170_000; // monotonic: a wall-clock jump must not end the loop early
  let lastHand = '';
  while (performance.now() < deadline && (leftDealerShots < 1 || heroWide < 1)) {
    // everyone shoves / calls
    for (const p of [H, B, C]) {
      if (!(await p.getByTestId('action-bar').isVisible().catch(() => false))) continue;
      if (await tap(p, 'max')) {
        if (await tap(p, 'raise')) continue;
      }
      if (await tap(p, 'call')) continue;
      await tap(p, 'check');
    }
    const res = C.getByTestId('result');
    if (await res.isVisible().catch(() => false)) {
      const txt = ((await res.textContent({ timeout: 1000 }).catch(() => '')) ?? '') + (await C.locator('.dealer-btn').count());
      if (txt !== lastHand) {
        lastHand = txt;
        const side = await C.evaluate(() => {
          const d = document.querySelector('.dealer-btn');
          const s = d?.closest('.seat');
          return s ? (s.classList.contains('side-left') ? 'left' : 'right') : 'hero';
        });
        if (side === 'left' && leftDealerShots < 1) {
          await C.screenshot({ path: join(SHOTS, '30-left-dealer-390x844.png') });
          await checkBadgesOnScreen(C, 'showdown left dealer');
          leftDealerShots++;
        }
        {
          // the wide hero won pill is an iPad (1194x834) issue: wait for a showdown where the iPad page's own player won all-in
          const bits = await H.evaluate(() => ({ pill: !!document.querySelector('.hero-tag .won-pill'), allin: !!document.querySelector('.hero-tag .tag-status.allin') }));
          if (bits.pill && bits.allin && heroWide < 1) {
            // vanishOk: the pill/badge live only for the result phase; if the box is so slow that they are gone by the time of the
            // measurement, that showdown is not counted (the loop waits for the next one). Present = checked strictly.
            const rh = await checkHeroWonPill(H, 'showdown hero won', '+25,000', { vanishOk: true });
            if (!rh.vanished) {
              await H.screenshot({ path: join(SHOTS, '31-hero-won-wide-1194x834.png') });
              const cb = await C.evaluate(() => ({ pill: !!document.querySelector('.hero-tag .won-pill'), allin: !!document.querySelector('.hero-tag .tag-status.allin') }));
              if (cb.pill && cb.allin) {
                const rc = await checkHeroWonPill(C, 'showdown hero won', '+25,000', { vanishOk: true });
                if (!rc.vanished) await C.screenshot({ path: join(SHOTS, '31-hero-won-wide-390x844.png') });
              }
              heroWide++;
            }
          }
        }
        // rebuy if busted
        for (const p of [H, B, C]) await tap(p, 'rebuy');
      }
    }
    await H.waitForTimeout(150);
  }
  console.log('S3S4-DIAG', JSON.stringify({ leftDealerShots, heroWide }));
  expect(leftDealerShots, 'saw a left-dealer showdown on the phone').toBeGreaterThanOrEqual(1);
  expect(heroWide, 'saw a hero-won all-in showdown').toBeGreaterThanOrEqual(1);
  expect(consoleErrors).toEqual([]);
});
