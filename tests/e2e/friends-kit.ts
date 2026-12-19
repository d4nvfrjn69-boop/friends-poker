// Shared helpers for the friends-*.spec.ts files (the old one-test friends.spec.ts is kept in tests/e2e/superseded/, not run).
// Every spec makes its own kit (createKit), so console errors, bad responses and shots are collected per test, not per worker.
import { expect, type Page, type BrowserContext, type Browser, type WebSocketRoute } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { layoutReport } from './layout.ts';
import { zbarAvailable, qrDecodeLog } from './qr.ts';

export const SHOTS = process.env.SHOTS_DIR ?? join(process.cwd(), 'test-results/shots');
mkdirSync(SHOTS, { recursive: true });
export const IPAD = { width: 1194, height: 834 };
export const PHONE = { width: 390, height: 844 };
// For timing-critical shots (all-in run-out) we cannot wait; the race-click toast is hidden in the image only.
export const HIDE_RACE_TOAST = '[data-code="notYourTurn"]{visibility:hidden !important}';
// The ONE way e2e specs dismiss a modal (db911b9 send-back, Dec 19 2026): Escape closes every Modal (useDialog), so press
// Escape once and verify the modal is gone. Replaces "Escape, then click .modal-back", which timed out once Escape closed it.
export async function closeModal(page: Page) {
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal-back')).toBeHidden();
}

export type Player = { ctx: BrowserContext; page: Page; hold?: Hold };

export function createKit(spec: string) {
  const consoleErrors: string[] = [];
  const badResponses: string[] = []; // any HTTP status >= 400 (404s included) on any page load or asset
  const shotsTaken: string[] = [];
  const watchResponses = (page: Page) => page.on('response', (r) => r.status() >= 400 && badResponses.push(`${r.status()} ${r.url()}`));

  async function newPlayer(browser: Browser, viewport = IPAD, opts: { hold?: boolean } = {}): Promise<Player> {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, acceptDownloads: true });
    const page = await ctx.newPage();
    page.on('console', (m) => m.type() === 'error' && consoleErrors.push(`${m.text()}`));
    page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
    watchResponses(page);
    const hold = opts.hold ? await installHold(page) : undefined;
    return { ctx, page, hold };
  }
  /** Close a friend's browser context as soon as their part of the flow is over (frees the WebKit processes). */
  async function closePlayer(p: Player) {
    await p.ctx.close().catch(() => {});
  }
  /** Screenshot at both required sizes. */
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
  /** End of every spec: write this spec's shot list and layout report, then no console error and no HTTP error. */
  async function finish(extra: Record<string, unknown> = {}) {
    writeFileSync(join(SHOTS, `shots-${spec}.json`), JSON.stringify({ spec, shotsTaken, consoleErrors, badResponses, ...extra }, null, 2));
    writeFileSync(join(SHOTS, `layout-check-${spec}.json`), JSON.stringify(layoutReport, null, 2));
    expect(consoleErrors).toEqual([]);
    expect(badResponses, 'no 404 or other HTTP error on any page').toEqual([]);
  }
  const qrInfo = () => ({ qrDecode: { zbarimg: zbarAvailable, results: qrDecodeLog } });
  return { consoleErrors, badResponses, shotsTaken, watchResponses, newPlayer, closePlayer, shot, finish, qrInfo };
}

export async function enter(page: Page, url: string, name: string) {
  await page.goto(url);
  await expect(page.getByTestId('notice')).toHaveText(
    "Play money, for entertainment only. Chips have no cash value and can't be bought, cashed out or exchanged. No real-money gambling. 18+.",
  );
  await expect(page.getByTestId('nobots')).toHaveText('No bots. Only people you invite.');
  await page.getByTestId('age-ok').click();
  await page.getByTestId('nickname').fill(name);
  await page.getByTestId('signup').click();
}
export const post = (page: Page, path: string) => page.request.post(path);

/**
 * One scripted tap on an action-bar button. Returns false only when the button is not shown (not this player's turn / not offered).
 * Uses the normal 15 s action limit (config actionTimeout). Gate 49588299148 job 3: the old 2500 ms limit was shorter than a
 * live-table click on the slow CI runner (passing clicks there took 1.9-2.4 s), and the failure was turned into false, so the
 * host's All-in (which landed just after the timeout) and Bee's Call (never sent) were both reported as
 * 'waiting for a live hand'. A click error is no longer swallowed: if the click times out, the real game state is checked
 * (did the action land?) without clicking again; if it did not land, the test fails with the real error.
 */
export async function tapAction(p: Page, id: string): Promise<boolean> {
  const el = p.getByTestId(id);
  if (!(await el.isVisible().catch(() => false))) return false;
  const before = await actionState(p);
  try {
    await el.click();
  } catch (err) {
    // Give a click that was sent late a moment to show up in the state; never click again.
    const end = Date.now() + 3000;
    for (;;) {
      if (landed(id, before, await actionState(p))) return true;
      if (Date.now() > end) break;
      await p.waitForTimeout(150);
    }
    throw new Error(`tap ${id}: click failed and the action did not land (state before ${JSON.stringify(before)}, now ${JSON.stringify(await actionState(p).catch(() => null))})`, { cause: err });
  }
  // A click that went through can still show the old buttons for a moment (gate 49944730157 jobs 1 and 9: Cy's Call stayed
  // ~1.3 s after the click landed, the next round saw it again and its click then waited 15 s for the vanished button).
  // Wait until the action shows in the state, so the next round never acts on a stale button. Never clicks again.
  const settled = Date.now() + 5000;
  while (!landed(id, before, await actionState(p)) && Date.now() < settled) await p.waitForTimeout(100);
  return true;
}

type ActionState = { bar: boolean; ids: string; slider: string | null; raiseMax: string | null };
async function actionState(p: Page): Promise<ActionState> {
  return p.evaluate(() => {
    const bar = document.querySelector('[data-testid="action-bar"]');
    const slider = document.querySelector('[data-testid="raise-slider"]') as HTMLInputElement | null;
    return {
      bar: !!bar && (bar as HTMLElement).offsetParent !== null,
      ids: bar ? [...bar.querySelectorAll('[data-testid]')].map((e) => e.getAttribute('data-testid')).join(',') : '',
      slider: slider ? slider.value : null,
      raiseMax: slider ? slider.max : null,
    };
  });
}
/** Did the tap on `id` take effect, judged from the page state? */
function landed(id: string, before: ActionState, now: ActionState): boolean {
  if (id === 'max') {
    // Max only moves the raise slider to the maximum; the action bar stays.
    if (now.slider != null && now.raiseMax != null && now.slider === now.raiseMax) return true;
    return !now.bar;
  }
  // fold / check / call / raise: the turn passes, so this player's action bar goes away or offers different buttons.
  return !now.bar || now.ids !== before.ids;
}

/** Whoever is to act takes a scripted action. Returns false when nobody acted. */
export async function actRound(players: Page[], plan: (seat: number) => 'shove' | 'call' | 'fold' | 'check') {
  const tap = tapAction;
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

/**
 * Small room for a short spec: host Ace creates "Friday Felt", Bee joins by the invite link and (with cy) Cy by the code,
 * the host approves them, and everybody sits (host seat 0, Bee seat 1, Cy seat 2). No shots; spec 1 covers the full invite flow.
 */
export async function openRoom(browser: Browser, k: ReturnType<typeof createKit>, opts: { cy?: boolean; hold?: boolean; sit?: boolean } = {}) {
  const host = await k.newPlayer(browser, IPAD, { hold: opts.hold });
  const bee = await k.newPlayer(browser);
  const cy = opts.cy ? await k.newPlayer(browser, PHONE, { hold: opts.hold }) : undefined;
  const H = host.page, B = bee.page, C = cy?.page;
  await enter(H, '/', 'Ace');
  await expect(H.getByTestId('hello')).toHaveText('Hi, Ace');
  await H.getByTestId('table-name-input').fill('Friday Felt');
  await H.getByTestId('create').click();
  await expect(H.getByTestId('table-name')).toHaveText('Friday Felt');
  await H.getByTestId('menu').click();
  await H.getByTestId('invite-open').click();
  const link = await H.getByTestId('invite-link').inputValue();
  const code = (await H.getByTestId('invite-code').textContent())!.trim();
  await closeModal(H);
  await enter(B, link, 'Bee');
  await expect(B.getByText('Request sent. Waiting for the host to approve you.')).toBeVisible();
  if (C) {
    await enter(C, '/', 'Cy');
    await C.getByTestId('code-input').fill(code.toLowerCase());
    await C.getByTestId('join').click();
    await expect(C.getByTestId('pending')).toBeVisible();
  }
  await H.getByTestId('menu').click();
  await H.getByTestId('host-open').click();
  await expect(H.getByTestId('approve-Bee')).toBeVisible();
  await H.getByTestId('approve-Bee').click();
  if (C) await H.getByTestId('approve-Cy').click();
  await closeModal(H);
  await expect(B.getByTestId('table-name')).toHaveText('Friday Felt');
  if (C) await expect(C.getByTestId('table-name')).toHaveText('Friday Felt');
  if (opts.sit !== false) {
    await H.getByTestId('sit-0').click();
    await B.getByTestId('sit-1').click();
    if (C) await C.getByTestId('sit-2').click();
    await expect(H.getByTestId('stack-0')).toHaveText('5,000 room chips');
  }
  return { host, bee, cy, H, B, C, link, code };
}

/** Host clicks Deal, then the table plays until the first action of the hand has been taken (so a hand is really live, not just asked for). */
export async function dealAndStartHand(H: Page, pages: Page[]) {
  await H.getByTestId('deal').click();
  await expect
    .poll(() => actRound(pages, () => 'shove'), { message: 'waiting for a live hand: somebody has the turn and shoves' })
    .toBe(true);
}

/** Host pauses the table (the live hand still finishes), and the live hand is played out; resolves when Deal is back. */
export async function pauseAndFinishHand(H: Page, pages: Page[]) {
  await H.getByTestId('menu').click();
  await H.getByTestId('host-open').click();
  await H.getByTestId('run-toggle').click();
  await closeModal(H);
  await finishLiveHand(H, pages);
}
/** Play the live hand out; Deal appears once it has ended. (20 s, the same wait the old test used.) */
export async function finishLiveHand(H: Page, pages: Page[]) {
  await expect
    .poll(async () => {
      await actRound(pages, () => 'shove');
      return await H.getByTestId('deal').isVisible().catch(() => false);
    }, { timeout: 20_000, message: 'waiting for Deal to come back (hand over, table paused): the live hand is played out by shoving' })
    .toBe(true);
}

/**
 * Holds the page's websocket in the BROWSER-side route (page.routeWebSocket to the real server). The server keeps running on its own
 * timers; the page just sees the table state frozen at a chosen server message, so a shot taken then does not race the server's
 * run-out/result timers (and a box freeze while the hold is on cannot let the hand run past the shot).
 *   armOdds   : after the first table view of a live hand that carries all-in odds, hold every later server message
 *   armResult : after the first table view of each hand that carries its result, hold every later server message
 * release() replays the held messages in order (and may hold again at a result inside the replay).
 */
export type Hold = { armOdds(on: boolean): void; armResult(on: boolean): void; held(): 'odds' | 'result' | null; release(): void };
export async function installHold(page: Page): Promise<Hold> {
  const st = { held: null as 'odds' | 'result' | null, odds: false, result: false, queue: [] as (string | Buffer)[], ws: null as WebSocketRoute | null, lastResultHand: -1 };
  const deliver = (m: string | Buffer) => {
    let msg: any = null;
    if (typeof m === 'string') { try { msg = JSON.parse(m); } catch {} }
    if (st.held) {
      if (msg?.t === 'pong') st.ws!.send(m);
      else st.queue.push(m);
      return;
    }
    st.ws!.send(m);
    const tab = msg?.t === 'table' ? msg.table : null;
    if (st.odds && tab?.hand?.live && tab.hand.odds) { st.odds = false; st.held = 'odds'; }
    else if (st.result && tab?.result && tab.handNo !== st.lastResultHand) { st.lastResultHand = tab.handNo; st.held = 'result'; }
  };
  await page.routeWebSocket(/\/ws$/, (ws) => {
    const server = ws.connectToServer();
    st.ws = ws; st.held = null; st.queue = [];
    ws.onMessage((m) => server.send(m));
    server.onMessage((m) => deliver(m));
  });
  return {
    armOdds: (on) => { st.odds = on; },
    armResult: (on) => { st.result = on; },
    held: () => st.held,
    release: () => { const q = st.queue; st.queue = []; st.held = null; for (const m of q) deliver(m); },
  };
}
