// Sit & Go end rules on screen (Paul r1 S5, round 2), deterministic: the table view is faked over a mocked WebSocket
// (page.routeWebSocket, same view shape as server/view.ts), so no 36-minute blind schedule or idle run is needed.
// States: last level with the overtime countdown; finished by the overtime cap (places by chip count); cancelled because
// nobody played for SNG_IDLE_HANDS hands. Shots at 1194x834 and 390x844; the status bar must stay inside the screen.
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { checkLayout, crowdedProblems } from './layout.ts';
import { fakeTable } from './fake-table.ts';
import { SNG_MAX_SEATS, SNG_STACK } from '../../shared/sitgo.ts';
import { SNG_IDLE_HANDS, SNG_LEVELS } from '../../shared/sitgo.ts';
import { S } from '../../shared/strings.ts';

// Every test makes its own contexts with browser.newContext (a mocked socket page each). Playwright only closes them when the worker
// ends, so ~60 open pages kept animating and starved the later tests (loop 2357, load 100). Close them after each test.
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close().catch(() => {})));
});

// The 8 free adult characters (shared/catalog.ts), as the server gives them to real players (game.ts signup cycles through them).
// The old id 'ava_ace' is not in the art manifest, so every mocked-socket shot showed empty avatar circles.
const FIXTURE_AVATARS = ['char_maya', 'char_kenji', 'char_arthur', 'char_priya', 'char_diego', 'char_elena', 'char_marcus', 'char_hana'];
const SHOTS = process.env.SHOTS_DIR ?? join(process.cwd(), 'test-results/shots');
mkdirSync(SHOTS, { recursive: true });
const IPAD = { width: 1194, height: 834 };
const PHONE = { width: 390, height: 844 };
const LAST = SNG_LEVELS[SNG_LEVELS.length - 1];

function sngView(status: 'running' | 'finished' | 'cancelled', endReason: string | null) {
  const finish =
    status === 'finished'
      ? [
          { place: 1, name: 'Ace', award: 'trophy1' },
          { place: 2, name: 'Player2', award: 'badge2' },
          { place: 3, name: 'Player3', award: null },
        ]
      : [];
  return {
    status, stack: 3000, seats: 3, seated: 3, level: SNG_LEVELS.length, levels: SNG_LEVELS.length, sb: LAST.sb, bb: LAST.bb,
    next: null, nextInMs: null, endInMs: status === 'running' ? 7 * 60_000 + 59_000 : null, endReason,
    left: status === 'running' ? 3 : status === 'finished' ? 1 : 0, finish,
    me: { place: status === 'finished' ? 1 : null, award: status === 'finished' ? 'trophy1' : null },
  };
}
/** Same shape as the table view the server sends (server/view.ts); 3 seated players, hand 1 live, nobody to act. */
function fakeTable3() {
  const seats = Array.from({ length: 3 }, (_, i) => ({
    seat: i, playerId: `p${i}`, name: i === 0 ? 'Ace' : `Player${i + 1}`, stack: 2000, connected: true, sittingOut: false, away: false, leaving: false,
    inHand: true, folded: false, allIn: false, committed: 0, lastAction: null, cards: i === 0 ? ['As', 'Kd'] : null, hasCards: true, isTurn: false, won: 0,
    bestKey: null, bestCards: null, avatar: FIXTURE_AVATARS[i % FIXTURE_AVATARS.length], frame: 'frame_none', odds: null,
  }));
  return {
    id: 'ABCDEFGHIJKLMNOP', name: 'Friday Go', currency: 'SESSION', hostId: 'p0', isHost: false, locked: false,
    settings: { smallBlind: 50, bigBlind: 100, startingStack: 3000, maxSeats: 3, turnSeconds: 30 },
    pending: [], running: true, handNo: 40, seats, seatedCount: 3, button: 2, sb: 2, bb: 0, nextCommit: 'c'.repeat(64),
    hand: {
      no: 40, street: 'preflop', live: true, board: [], pot: 0, potTotal: 0, currentBet: 0, toAct: null, turnMsLeft: 0, turnMs: 30000,
      runout: false, pendingRunout: false, commit: 'c'.repeat(64), seedsMixed: 0, odds: null,
    },
    result: null, lastFair: null,
    me: { seat: 0, seated: true, legal: null, busted: false, sittingOut: false },
    hostPanel: null, watchers: 0, sng: null,
  };
}
function table(status: 'running' | 'finished' | 'cancelled', endReason: string | null) {
  const t: any = fakeTable3();
  t.settings = { ...t.settings, smallBlind: LAST.sb, bigBlind: LAST.bb };
  if (status !== 'running') {
    t.hand = null;
    t.running = false;
    t.seats = t.seats.map(() => null);
    t.seatedCount = 0;
    t.me = { seat: null, seated: false, legal: null, busted: false, sittingOut: false };
  }
  t.sng = sngView(status, endReason);
  return t;
}

async function setup(page: Page) {
  let current: any = table('running', null);
  let sock: { send: (m: string) => void } | null = null;
  const push = (t: any) => {
    current = t;
    sock?.send(JSON.stringify({ t: 'table', table: current }));
  };
  await page.routeWebSocket(/\/ws$/, (ws) => {
    sock = ws;
    ws.onMessage((raw) => {
      const m = JSON.parse(String(raw));
      if (m.t === 'hello') {
        ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } }));
        ws.send(JSON.stringify({ t: 'table', table: current }));
      } else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' }));
    });
  });
  return push;
}
async function shots(page: Page, name: string) {
  for (const vp of [IPAD, PHONE]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(SHOTS, `${name}-${vp.width}x${vp.height}.png`) });
  }
}

test('Sit & Go end rules on screen: last-level countdown, overtime finish by chip count, idle cancel; 1194x834 and 390x844', async ({ browser }) => {
  const errors: string[] = [];
  const ctx = await browser.newContext({ viewport: IPAD, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
  const push = await setup(page);
  await page.goto('/t/ABCDEFGHIJKLMNOP');

  // 1. last level: the bar shows the countdown to the overtime end, inside the screen at both sizes
  await expect(page.getByTestId('sng-next')).toHaveText(/^Game ends in \d+:\d\d$/);
  for (const vp of [IPAD, PHONE]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(300);
    const b = await page.getByTestId('sng-bar').boundingBox();
    expect(b, 'sng bar visible').not.toBeNull();
    expect(b!.x).toBeGreaterThanOrEqual(0);
    expect(b!.x + b!.width).toBeLessThanOrEqual(vp.width);
    const lines = await page.getByTestId('sng-next').evaluate((el) => new Set([...el.getClientRects()].map((r) => Math.round(r.top))).size);
    expect(lines, `countdown on one line at ${vp.width}x${vp.height}`).toBeLessThanOrEqual(1);
  }
  await checkLayout(page, 'sitgo-last-level');
  // the countdown screen also passes the strict crowded-table + bet-ownership check at both sizes
  for (const vp of [IPAD, PHONE]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(300);
    expect(await crowdedProblems(page, 'sitgo-last-level'), `crowded check, last level ${vp.width}x${vp.height}`).toEqual([]);
  }
  await shots(page, '36-sitgo-last-level');

  // 2. finished by the overtime cap: places by table-chip count, the note says so, no prize or chip amount
  push(table('finished', 'timeCap'));
  await expect(page.getByTestId('sng-finish')).toBeVisible();
  await expect(page.getByTestId('sng-timecap')).toHaveText(S.sng.timeCapNote);
  await expect(page.getByTestId('sng-my-prize')).toHaveCount(0);
  await expect(page.getByTestId('sng-result-note')).toHaveText(S.sng.resultNote);
  await expect(page.getByTestId('sng-place-1')).toContainText('1st');
  await expect(page.getByTestId('sng-my-award')).toContainText(S.sng.youEarned(S.sng.awardName.trophy1)); // cosmetic profile badge
  for (const vp of [IPAD, PHONE]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(300);
    expect(await crowdedProblems(page, 'sitgo-timecap-finish'), `crowded check, finish ${vp.width}x${vp.height}`).toEqual([]);
  }
  await shots(page, '37-sitgo-timecap-finish');

  // 3. cancelled because nobody played: daily chips were not used
  expect(await page.content()).not.toMatch(/\$|jackpot|big win|\bvip\b|rebuy/i);
  await page.close();
  const page2 = await ctx.newPage();
  page2.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page2.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page2.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
  const push2 = await setup(page2);
  push2(table('cancelled', 'idle'));
  await page2.goto('/t/ABCDEFGHIJKLMNOP');
  await expect(page2.getByTestId('sng-cancelled')).toHaveText(S.sng.idleCancelled(SNG_IDLE_HANDS));
  await expect(page2.getByTestId('sng-cancelled')).toContainText('10 hands in a row');
  for (const vp of [IPAD, PHONE]) {
    await page2.setViewportSize(vp);
    await page2.waitForTimeout(300);
    expect(await crowdedProblems(page2, 'sitgo-idle-cancelled'), `crowded check, cancelled ${vp.width}x${vp.height}`).toEqual([]);
  }
  await shots(page2, '38-sitgo-idle-cancelled');

  expect(await page2.content()).not.toMatch(/\$|jackpot|big win|\bvip\b|rebuy/i);
  expect(errors, 'console errors / HTTP >= 400').toEqual([]);
});

// Paul r1 hardening: the end of a Sit & Go failed on the server (rolled back). The bar says the tournament is paused (daily chips
// were not used); the toast says the same once. Strict crowded-table + ownership check with the long paused line at both sizes.
test('Sit & Go paused after a failed finish: paused line + notice, strict layout at 1194x834 and 390x844', async ({ browser }) => {
  const errors: string[] = [];
  const ctx = await browser.newContext({ viewport: IPAD, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
  const t: any = table('running', null);
  t.running = false;
  t.hand = null;
  t.sng = { ...t.sng, paused: true, endInMs: null };
  await page.routeWebSocket(/\/ws$/, (ws) => {
    ws.onMessage((raw) => {
      const m = JSON.parse(String(raw));
      if (m.t === 'hello') {
        ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } }));
        ws.send(JSON.stringify({ t: 'table', table: t }));
        ws.send(JSON.stringify({ t: 'notice', code: 'sngPaused' }));
      } else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' }));
    });
  });
  await page.goto('/t/ABCDEFGHIJKLMNOP');
  await expect(page.getByTestId('sng-paused')).toHaveText(S.sng.paused);
  await expect(page.getByTestId('sng-paused-box')).toContainText(S.sng.pausedTitle);
  await expect(page.getByText(S.sng.pausedToast)).toBeVisible(); // the one-off notice (toast)
  await expect(page.getByTestId('sng-next')).toHaveText(S.sng.pausedShort);
  for (const vp of [IPAD, PHONE]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(300);
    await expect(page.getByTestId('sng-paused-box')).toBeVisible();
    const b = await page.getByTestId('sng-paused').boundingBox();
    expect(b!.x).toBeGreaterThanOrEqual(0);
    expect(b!.x + b!.width).toBeLessThanOrEqual(vp.width);
    expect(await crowdedProblems(page, 'sitgo-paused'), `crowded check, paused ${vp.width}x${vp.height}`).toEqual([]);
  }
  await checkLayout(page, 'sitgo-paused');
  await shots(page, '38b-sitgo-paused');
  expect(await page.content()).not.toMatch(/\$|jackpot|big win|\bvip\b|rebuy/i);
  expect(errors, 'console errors / HTTP >= 400').toEqual([]);
});

// The fullest Sit & Go table: SNG_MAX_SEATS players in the last level (countdown in the status bar), every player all-in with the
// biggest bet a Sit & Go allows (all the chips in play: SNG_MAX_SEATS x SNG_STACK, no rebuys), with and without the action bar.
// Strict crowded-table + bet-ownership check at both sizes: nothing under the status bar, every pill by its own seat.
test('Sit & Go crowded: full table in the last level, widest Sit & Go bets in every seat, countdown bar: strict layout at 1194x834 and 390x844', async ({ browser }) => {
  const MAXBET = SNG_MAX_SEATS * SNG_STACK;
  const ctx = await browser.newContext({ viewport: IPAD, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const push = await setup(page);
  const full = (bar: boolean) => {
    const t: any = fakeTable(SNG_MAX_SEATS, MAXBET, bar);
    for (const s of t.seats) s.committed = MAXBET;
    t.hand.pot = t.hand.potTotal = MAXBET * SNG_MAX_SEATS;
    t.settings = { ...t.settings, smallBlind: LAST.sb, bigBlind: LAST.bb, startingStack: SNG_STACK };
    t.sng = { ...sngView('running', null), seats: SNG_MAX_SEATS, seated: SNG_MAX_SEATS, left: SNG_MAX_SEATS };
    if (bar) t.me.legal = { canCheck: false, canCall: false, callAmount: 0, canRaise: false, minRaiseTo: 0, maxRaiseTo: 0 };
    return t;
  };
  await page.goto('/t/ABCDEFGHIJKLMNOP');
  const problems: string[] = [];
  for (const bar of [true, false]) {
    push(full(bar));
    await expect(page.locator('.bet:not(.bet-ghost)')).toHaveCount(SNG_MAX_SEATS);
    await expect(page.getByTestId('sng-next')).toHaveText(/^Game ends in \d+:\d\d$/);
    for (const vp of [IPAD, PHONE]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(700);
      problems.push(...(await crowdedProblems(page, `sitgo ${SNG_MAX_SEATS} seats ${bar ? '+bar' : ''}`)));
      if (!bar) await page.screenshot({ path: join(SHOTS, `39-sitgo-crowded-${SNG_MAX_SEATS}seats-${vp.width}x${vp.height}.png`) });
    }
  }
  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});
