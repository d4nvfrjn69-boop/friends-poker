// Deterministic hero-bet layout check: the hero (the page's own player) has a committed bet while the action bar is up,
// at 1194x834 and 390x844, heads-up and 3-handed. The hero bet pill must not touch own hole cards, board slots, the D,
// the hero tag, the won pill or the ALL-IN badge.
import { test, expect, type Page, type Browser } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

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

async function newPlayer(browser: Browser, viewport = IPAD) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  return ctx.newPage();
}
async function enter(page: Page, url: string, name: string) {
  await page.goto(url);
  await page.getByTestId('age-ok').click();
  await page.getByTestId('nickname').fill(name);
  await page.getByTestId('signup').click();
}

type Box = { name: string; x: number; y: number; r: number; b: number };

/** Boxes on one page at its current viewport. heroBet = the bet pill of the page's own seat. */
async function measure(page: Page) {
  return page.evaluate(() => {
    const vis = (el: Element) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) !== 0 && r.width > 0 && r.height > 0;
    };
    const box = (name: string, el: Element): Box => {
      const q = el.getBoundingClientRect();
      return { name, x: q.left, y: q.top, r: q.right, b: q.bottom };
    };
    const bets = [...document.querySelectorAll('.bet')].filter(vis);
    // the hero's own seat comes from the hero tag (data-testid seat-N); the hero bet pill is bet-N. No "lowest pill" guessing.
    const seatEl = document.querySelector('.hero-tag [data-testid^="seat-"]');
    const heroSeat = seatEl ? (seatEl.getAttribute('data-testid') ?? '').replace('seat-', '') : null;
    const all = bets.map((el) => box(`bet ${(el as HTMLElement).dataset.testid}`, el));
    const heroEl = heroSeat === null ? null : bets.find((el) => (el as HTMLElement).dataset.testid === `bet-${heroSeat}`) ?? null;
    const hero = heroEl ? box(`bet bet-${heroSeat}`, heroEl) : null;
    const others: Box[] = [];
    document.querySelectorAll('.hero-cards').forEach((el) => vis(el) && others.push(box('my-hole-cards', el)));
    document.querySelectorAll('.board > .card').forEach((el, i) => vis(el) && others.push(box(`board[${i}]`, el)));
    document.querySelectorAll('.hero-tag .dealer-btn').forEach((el) => vis(el) && others.push(box('hero-D', el)));
    document.querySelectorAll('.hero-tag .tag').forEach((el) => vis(el) && others.push(box('hero-tag', el)));
    document.querySelectorAll('.hero-tag .won-pill').forEach((el) => vis(el) && others.push(box('hero-won-pill', el)));
    document.querySelectorAll('.hero-tag .tag-status').forEach((el) => vis(el) && others.push(box('hero-status', el)));
    const stage = document.querySelector('.stage')!.getBoundingClientRect();
    return { hero, all, others, stage: { top: stage.top, h: stage.height } };
  });
}
// strict: any shared area (even a fraction of a px) is an overlap; no slack
const hit = (a: Box, b: Box) => a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b;
const f = (a: Box) => `[${Math.round(a.x)}-${Math.round(a.r)} x ${Math.round(a.y)}-${Math.round(a.b)}]`;

async function setupTable(browser: Browser, players: number) {
  const H = await newPlayer(browser, IPAD);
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
  const others: Page[] = [];
  const names = ['Bee', 'Cy'];
  for (let i = 0; i < players - 1; i++) {
    const p = await newPlayer(browser, i === 0 ? PHONE : IPAD);
    await enter(p, link, names[i]);
    others.push(p);
  }
  await H.getByTestId('menu').click();
  await H.getByTestId('host-open').click();
  for (const n of names.slice(0, players - 1)) await H.getByTestId(`approve-${n}`).click();
  await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });
  const all = [H, ...others];
  for (const [i, p] of all.entries()) {
    // An approved friend reaches the table only after the approval arrives; on a slow machine that can be after a one-shot
    // isVisible() check, which then skipped the sit and left the friend watching (CI run 49285094483: no hand ever started).
    // Wait for the table, then sit if not seated yet, then wait until the seat shows this player's stack.
    await expect(p.getByTestId('table-name')).toBeVisible();
    const sit = p.getByTestId(`sit-${i}`);
    const stack = p.getByTestId(`stack-${i}`);
    await expect(sit.or(stack).first()).toBeVisible();
    if (await sit.isVisible()) await sit.click();
    await expect(stack).toBeVisible();
  }
  await H.getByTestId('deal').click();
  return all;
}

async function clickIf(p: Page, id: string) {
  const b = p.getByTestId(id);
  if (await b.isVisible().catch(() => false)) {
    await b.click({ timeout: 2000 }).catch(() => {});
    return true;
  }
  return false;
}

/** Keep the table running: rebuy, "I'm back" after a sit-out, and Deal (host) between games. */
async function keepGoing(all: Page[]) {
  for (const q of all) {
    await clickIf(q, 'rebuy');
    await clickIf(q, 'im-back');
    await clickIf(q, 'deal');
  }
}

/** The measured page `p` is to act and has no committed bet of its own: it bets/raises the minimum, so it has a bet. */
async function heroCommits(p: Page) {
  await clickIf(p, 'raise');
}

/**
 * Drive the hand so that the measured page `p` is to act (action bar up) AND has a committed bet of its own:
 *  - p to act, p has a bet  -> done (measure before p acts)
 *  - p to act, p has no bet -> p bets/raises the minimum
 *  - other to act           -> if p has a bet and the other can raise, the other re-raises so the action comes back to p;
 *                              otherwise the other calls/checks.
 */
async function waitHeroBetWithActionBar(p: Page, all: Page[], ms: number, diag: string[] = []) {
  const end = performance.now() + ms;
  const t0 = performance.now();
  let polls = 0, barSeen = 0, betSeen = 0;
  let last = '';
  while (performance.now() < end) {
    await keepGoing(all);
    const m = await measure(p);
    const mine = await p.getByTestId('action-bar').isVisible().catch(() => false);
    polls++;
    if (mine) barSeen++;
    if (m.hero) betSeen++;
    last = `action bar on the measured page: ${mine ? 'visible' : 'NOT visible'}; hero bet pill: ${m.hero ? 'shown' : 'NOT shown'}`;
    if (mine && m.hero) return true;
    if (mine) {
      await heroCommits(p);
    } else {
      for (const q of all) {
        if (q === p) continue;
        if (!(await q.getByTestId('action-bar').isVisible().catch(() => false))) continue;
        const pHasBet = !!(await measure(p)).hero;
        if (pHasBet && (await clickIf(q, 'raise'))) continue;
        if (await clickIf(q, 'call')) continue;
        await clickIf(q, 'check');
      }
    }
    await p.waitForTimeout(150);
  }
  const missing = [barSeen === 0 ? 'the action bar never showed on the measured page' : null, betSeen === 0 ? 'the hero bet pill never showed' : null].filter(Boolean);
  diag.push(
    `waited ${Math.round(performance.now() - t0)} ms (limit ${ms} ms, ${polls} polls) for BOTH the action bar on the measured page AND its own committed bet pill; ` +
      `last view: ${last || 'nothing measured'}; polls with the action bar: ${barSeen}, with the hero bet pill: ${betSeen}` +
      (missing.length ? `; ${missing.join('; ')}` : '; both were seen, but never at the same time'),
  );
  return false;
}

for (const players of [2, 3]) {
  test(`hero bet layout: ${players}-handed, hero has a committed bet, action bar up, 1194x834 and 390x844`, async ({ browser }) => {
    const all = await setupTable(browser, players);
    const problems: string[] = [];
    // every page is a hero of its own; check each page at its own size and at the other size (resize only between checks, before the measurement)
    for (const p of all) {
      const diag: string[] = [];
      const ok = await waitHeroBetWithActionBar(p, all, 60_000, diag);
      expect(ok, `the measured page has its action bar and its own bet. ${diag.join(' ')}`).toBe(true);
      const orig = p.viewportSize()!;
      for (const vp of [IPAD, PHONE]) {
        await p.setViewportSize(vp);
        await p.waitForTimeout(400);
        const stillMine = await p.getByTestId('action-bar').isVisible().catch(() => false);
        const m = await measure(p);
        if (!m.hero) {
          problems.push(`${players}-handed ${vp.width}x${vp.height}: no hero bet pill`);
          continue;
        }
        for (const o of m.others) if (hit(m.hero, o)) problems.push(`${players}-handed ${vp.width}x${vp.height}: ${m.hero.name} ${f(m.hero)} <-> ${o.name} ${f(o)}`);
        await p.screenshot({ path: join(SHOTS, `32-hero-bet-${players}handed-${vp.width}x${vp.height}.png`) });
        console.log(`HEROBET ${players}-handed ${vp.width}x${vp.height} actionBar=${stillMine} hero=${m.hero.name}[${m.hero.x.toFixed(1)}-${m.hero.r.toFixed(1)} x ${m.hero.y.toFixed(2)}-${m.hero.b.toFixed(2)}] stage=${JSON.stringify(m.stage)} others=${m.others.map((o) => o.name + `[${o.x.toFixed(1)}-${o.r.toFixed(1)} x ${o.y.toFixed(2)}-${o.b.toFixed(2)}]`).join(' ')}`);
      }
      await p.setViewportSize(orig);
    }
    expect(problems, 'hero bet pill overlaps').toEqual([]);
  });
}
