// Friends 2/6: three friends play real hands on the real server timers: raise slider, all-in odds shot, side pot banner shot, no "$", chip audit.
// Split out of the old friends.spec.ts (superseded/, not run). Step map: tests/e2e/FRIENDS-SPLIT-COVERAGE.md.
//
// Shots 08 (all-in odds, before the banner) and 09 (side pot result) no longer race the server's run-out and result timers:
// the iPad and phone pages are held on the real websocket (installHold in friends-kit.ts). The server still deals, runs out and
// ends the hand on its own timers; the page keeps showing the first all-in table view (odds, no banner) until the test has taken
// the shots, then shows the result view the server sent. The test waits on what the server sent (held view arrived), never on
// a fixed screenshot time, so a box freeze cannot let the hand run past the shot.
import { test, expect } from '@playwright/test';
import { join } from 'node:path';
import { checkLayout, checkShowdownBadges, checkBadgesOnScreen } from './layout.ts';
import { createKit, openRoom, actRound, tapAction, pauseAndFinishHand, post, IPAD, PHONE, SHOTS, HIDE_RACE_TOAST } from './friends-kit.ts';

test('friends 2/6 all-in hand: slider, all-in odds (shot 08), side pot banner (shot 09), no $, chip audit', async ({ browser }) => {
  const k = createKit('2-allin-sidepot');
  const { shot, closePlayer, shotsTaken } = k;
  const { host, bee, cy, H, B, C } = await openRoom(browser, k, { cy: true, hold: true });
  const holdH = host.hold!, holdC = cy!.hold!;
  expect(await setUnequalStacks(H), 'unequal stacks before the first deal').toBe(true);
  await H.getByTestId('deal').click();

  // ---- play: hand 1 seat 2 folds, others shove/call; later hands everyone shoves ----
  const pages = [H, B, C!];
  let sawRunoutOdds = false, sawSidePot = false, sawSlider = false, hands = 0;

/** Gate 50058734775 shards 1, 2 and 4: side pot never appeared in 150 s because the deck is random and two busted players
 *  rebuy to the same 5,000, so the big stack's extra is returned and no side pot is made. Set unequal stacks between hands
 *  (test hook only) so a three-way all-in must make a side pot. */
async function setUnequalStacks(page: import('@playwright/test').Page) {
  const id = new URL(page.url()).pathname.split('/').filter(Boolean).pop() ?? '';
  const res = await page.request.post(`/__test/stacks?id=${encodeURIComponent(id)}&stacks=8000,5000,2000`);
  return res.ok();
}

  const deadline = performance.now() + 150_000; // monotonic: a wall-clock jump (VM fork/freeze) must not end the loop early
  const loopWall0 = Date.now(), loopMono0 = performance.now(); // diagnostics only: tells a wall-clock jump from a slow run
  for (const h of [holdH, holdC]) { h.armOdds(true); h.armResult(true); }
  while (performance.now() < deadline && (!sawSidePot || !sawRunoutOdds || hands < 3)) {
    // rebuy busted players
    for (const p of pages) if (await p.getByTestId('rebuy').isVisible().catch(() => false)) await p.getByTestId('rebuy').click();
    // A player who missed two turns in a row is sat out by the server until "I'm back". If that happens (slow
    // machine / missed clicks) and fewer than 2 players stay eligible, no new hand starts and the loop spins until
    // the test timeout. Bring sat-out players back, and restart the table if the host's Deal button is showing.
    for (const p of pages) if (await p.getByTestId('im-back').isVisible().catch(() => false)) await p.getByTestId('im-back').click({ timeout: 2500 }).catch(() => {});
    if (await H.getByTestId('deal').isVisible().catch(() => false)) await setUnequalStacks(H);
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
    // Shot 08: both pages hold the first all-in view of the hand (odds on screen, hand still live, no banner).
    if (!sawRunoutOdds && holdH.held() === 'odds') {
      await expect.poll(() => holdC.held(), { message: 'the phone page also reached the all-in view (odds held)' }).toBe('odds');
      await expect(H.locator('[data-testid^="odds-"]').first()).toBeVisible();
      if (!((await H.getByTestId('odds-1').isVisible()) && (await H.getByTestId('odds-0').isVisible()))) {
        // the host or Bee is not in this all-in (folded or busted): not the scene for shot 08; run this hand out and wait for the next all-in
        for (const h of [holdH, holdC]) { h.release(); h.armOdds(true); }
        continue;
      }
      sawRunoutOdds = true;
      // Read every visible equity pill in ONE evaluate (one atomic snapshot of the DOM), not one locator at a time.
      // Poll the snapshot until the displayed equities sum to 100 within rounding. The default expect timeout is NOT raised.
      const pillSum = () =>
        H.evaluate(() => {
          const v = [0, 1, 2].map((i) => document.querySelector(`[data-testid="odds-${i}"]`)).filter((e): e is Element => !!e).map((e) => parseFloat(e.textContent ?? ''));
          return { n: v.length, sum: v.reduce((x, y) => x + y, 0) };
        });
      await expect.poll(async () => { const r = await pillSum(); return r.n >= 2 && Math.abs(r.sum - 100) < 0.35; }, { message: 'equity pills sum to 100 (rounding), read atomically' }).toBe(true);
      // finish the deal animation (cards slide in) so the shot shows the resting layout; the runout itself is not a CSS animation
      for (const p of [H, C!])
        await p.evaluate(() => {
          for (const a of document.getAnimations()) {
            const t = a.effect?.getComputedTiming();
            if (t && t.iterations !== Infinity) {
              try { a.finish(); } catch {}
            }
          }
        });
      for (const p of [H, C!]) expect(await p.getByTestId('result').isVisible().catch(() => false), 'shot 08 is taken before the result banner (pages are held on the all-in view)').toBe(false);
      await Promise.all([
        H.screenshot({ path: join(SHOTS, '08-allin-odds-1194x834.png'), style: HIDE_RACE_TOAST }),
        C!.screenshot({ path: join(SHOTS, '08-allin-odds-390x844.png'), style: HIDE_RACE_TOAST }),
      ]);
      // each shot's page is checked at its own size: H (iPad) for 1194x834, C (phone) for 390x844
      await checkLayout(H, 'all-in', IPAD);
      await checkLayout(C!, 'all-in', PHONE);
      shotsTaken.push('08-allin-odds-1194x834.png', '08-allin-odds-390x844.png');
      // let the page see what the server did meanwhile (run-out, result); the next hold is at the result view
      for (const h of [holdH, holdC]) { h.armOdds(false); h.release(); }
    }
    // Every hand: both pages are held on the server's result view (banner on screen), then released.
    if (holdH.held() === 'result') {
      await expect.poll(() => holdC.held(), { message: 'the phone page also reached the result view' }).toBe('result');
      await expect(H.getByTestId('result')).toBeVisible();
      await expect(C!.getByTestId('result')).toBeVisible();
      const txt = (await H.getByTestId('result').textContent()) ?? '';
      hands++;
      if (/Side pot/.test(txt) && !sawSidePot) {
        sawSidePot = true;
        await H.screenshot({ path: join(SHOTS, '09-side-pot-result-1194x834.png'), style: HIDE_RACE_TOAST });
        await C!.screenshot({ path: join(SHOTS, '09-side-pot-result-390x844.png'), style: HIDE_RACE_TOAST });
        shotsTaken.push('09-side-pot-result-1194x834.png', '09-side-pot-result-390x844.png');
        // showdown layout: dealer button vs opponent won pills / portraits / hole cards, each page at its own size, no resize
        await checkShowdownBadges(H, 'showdown');
        await checkShowdownBadges(C!, 'showdown');
        // Paul S3: every dealer button, status badge and won pill is fully inside the screen width
        await checkBadgesOnScreen(H, 'showdown');
        await checkBadgesOnScreen(C!, 'showdown');
      }
      for (const h of [holdH, holdC]) h.release();
    }
    if (!acted) await H.waitForTimeout(120);
  }
  for (const h of [holdH, holdC]) { h.armOdds(false); h.armResult(false); h.release(); }
  {
    // Always play the forced side-pot hand, so the banner does not depend on the random loop.
    // Gate 50185689261 gate 5: 8 hands and no side pot. Hand 1 folds seat 2 (Cy, the 2,000 stack), and later hands
    // only call the short all-in, so the big stack's extra chips are returned instead of making a side pot.
    // Stacks are reset only while Deal is showing, and the table deals the next hand itself.
    // Force one side-pot hand: pause, set 8000/5000/2000, deal, Cy all-in, the two bigger stacks call,
    // then on the flop the bigger stacks bet and call so both put in more than the short stack.
    if (!(await H.getByTestId('deal').isVisible().catch(() => false))) await pauseAndFinishHand(H, pages);
    for (const p of pages) if (await p.getByTestId('rebuy').isVisible().catch(() => false)) await p.getByTestId('rebuy').click();
    for (const p of pages) if (await p.getByTestId('im-back').isVisible().catch(() => false)) await p.getByTestId('im-back').click();
    if (!(await setUnequalStacks(H))) throw new Error('could not set stacks 8000/5000/2000 before the forced side-pot hand');
    for (const h of [holdH, holdC]) { h.armResult(false); h.release(); }
    await H.getByTestId('deal').click();
    await expect(H.getByTestId('result')).toBeHidden();
    for (const h of [holdH, holdC]) h.armResult(true);
    const boardCount = () => H.evaluate(() => document.querySelectorAll('.board .card:not(.slot)').length);
    const end = performance.now() + 60_000;
    let reached = false;
    let sawLive = false;
    while (performance.now() < end) {
      const resultNow = holdH.held() === 'result' || (await H.getByTestId('result').isVisible().catch(() => false));
      if (!resultNow) sawLive = true; // the previous hand's result must clear before this hand's result counts
      if (sawLive && resultNow) { reached = true; break; }
      let acted = false;
      for (const [seat, p] of pages.entries()) {
        if (!(await p.getByTestId('action-bar').isVisible().catch(() => false))) continue;
        const flop = (await boardCount()) >= 3;
        if (seat === 2) {
          if (await p.getByTestId('raise').isVisible().catch(() => false) && (await tapAction(p, 'max'))) await tapAction(p, 'raise');
          else if (await p.getByTestId('call').isVisible().catch(() => false)) await tapAction(p, 'call');
          else if (await p.getByTestId('check').isVisible().catch(() => false)) await tapAction(p, 'check');
        } else if (!flop) {
          if (await p.getByTestId('check').isVisible().catch(() => false)) await tapAction(p, 'check');
          else if (await p.getByTestId('call').isVisible().catch(() => false)) await tapAction(p, 'call');
        } else if (await p.getByTestId('raise').isVisible().catch(() => false) && (await tapAction(p, 'max'))) {
          await tapAction(p, 'raise');
        } else if (await p.getByTestId('call').isVisible().catch(() => false)) await tapAction(p, 'call');
        else if (await p.getByTestId('check').isVisible().catch(() => false)) await tapAction(p, 'check');
        acted = true;
        break;
      }
      if (!acted) await H.waitForTimeout(120);
    }
    if (!reached) throw new Error('forced side-pot hand did not reach a result');
    if (holdH.held() === 'result') await expect.poll(() => holdC.held(), { message: 'the phone page also reached the result view' }).toBe('result');
    await expect(H.getByTestId('result')).toBeVisible();
    const txt = (await H.getByTestId('result').textContent()) ?? '';
    console.log('SIDEPOT-FORCE', JSON.stringify({ txt: txt.slice(0, 240) }));
    hands++;
    if (/Side pot/.test(txt) && !sawSidePot) {
      sawSidePot = true;
      await H.screenshot({ path: join(SHOTS, '09-side-pot-result-1194x834.png'), style: HIDE_RACE_TOAST });
      await C!.screenshot({ path: join(SHOTS, '09-side-pot-result-390x844.png'), style: HIDE_RACE_TOAST });
      shotsTaken.push('09-side-pot-result-1194x834.png', '09-side-pot-result-390x844.png');
      await checkShowdownBadges(H, 'showdown');
      await checkShowdownBadges(C!, 'showdown');
      await checkBadgesOnScreen(H, 'showdown');
      await checkBadgesOnScreen(C!, 'showdown');
    }
    for (const h of [holdH, holdC]) { h.armResult(false); h.release(); }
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
  await closePlayer(bee);
  await closePlayer(cy!);
  await closePlayer(host);
  await k.finish();
});
