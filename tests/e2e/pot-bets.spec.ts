// Deterministic wide-pot layout check. The table view is faked over a mocked WebSocket (page.routeWebSocket), so no real
// game, timer or load can change what is on screen: every case shows a live all-in hand with the same view the server
// would send (server/view.ts shape), a wide "Pot N chips" pill and a committed bet pill on every opponent.
// Cases (seated players): heads-up, 3, 6 (Sit & Go, all stacks in: Pot 18,000) and 9 (cash game, 50,000 bets in:
// Pot 400,100), at 1194x834 and 390x844. Strict: any shared area, however small, is an overlap (no px slack).
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const SHOTS = process.env.SHOTS_DIR ?? join(process.cwd(), 'test-results/shots');
mkdirSync(SHOTS, { recursive: true });
const IPAD = { width: 1194, height: 834 };
const PHONE = { width: 390, height: 844 };

// players, per-player all-in bet, pot (every player has put the same bet in, plus nothing else)
const CASES = [
  { n: 2, bet: 50000, label: 'headsup' },
  { n: 3, bet: 100000, label: '3handed' },
  { n: 6, bet: 3580, label: '6handed-sitgo' }, // 5 x 3,580 + the hero's 100 = Pot 18,000 chips
  { n: 9, bet: 50000, label: '9handed-cash' }, // 8 x 50,000 + 100 = Pot 400,100 chips
];

// bar = the hero is to act (action bar up, hero has only the 100 big blind in); otherwise the hero is all in too, no action bar.
// The stage is taller without the action bar, so the pot pill sits lower: both states are checked.
function seat(i: number, bet: number, bar: boolean) {
  const hero = i === 0;
  const committed = hero && bar ? 100 : bet;
  return {
    seat: i, playerId: `p${i}`, name: hero ? 'Ace' : `Player${i + 1}`, stack: 0, connected: true, sittingOut: false, away: false, leaving: false,
    inHand: true, folded: false, allIn: true, committed, lastAction: 'allIn', cards: null as string[] | null, hasCards: true, isTurn: hero && bar, won: 0,
    bestKey: null, bestCards: null, avatar: 'ava_ace', frame: 'frame_none', odds: null,
  };
}
export function fakeTable(n: number, bet: number, bar: boolean) {
  const seats = Array.from({ length: n }, (_, i) => seat(i, bet, bar));
  seats[0].cards = ['As', 'Kd'];
  const potTotal = bar ? bet * (n - 1) + 100 : bet * n;
  return {
    id: 'ABCDEFGHIJKLMNOP', name: 'Wide Pot', currency: 'SESSION', hostId: 'p0', isHost: false, locked: false,
    settings: { smallBlind: 50, bigBlind: 100, startingStack: 50000, maxSeats: n, turnSeconds: 600 },
    pending: [], running: true, handNo: 1, seats, seatedCount: n, button: n - 1, sb: n - 1, bb: 0, nextCommit: 'c'.repeat(64),
    hand: {
      no: 1, street: 'preflop', live: true, board: [], pot: potTotal, potTotal, currentBet: bet, toAct: bar ? 0 : null, turnMsLeft: 0, turnMs: 600000,
      runout: false, pendingRunout: false, commit: 'c'.repeat(64), seedsMixed: 0, odds: null,
    },
    result: null, lastFair: null,
    me: { seat: 0, seated: true, legal: bar ? { canCheck: false, canCall: true, callAmount: bet - 100, canRaise: true, minRaiseTo: bet * 2, maxRaiseTo: bet * 2 } : null, busted: false, sittingOut: false },
    hostPanel: null, watchers: 0, sng: null,
  };
}

type Box = { name: string; x: number; y: number; r: number; b: number };
const hit = (a: Box, b: Box) => a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b;
const f = (a: Box) => `[${a.x.toFixed(1)}-${a.r.toFixed(1)} x ${a.y.toFixed(1)}-${a.b.toFixed(1)}]`;

async function boxes(page: Page) {
  return page.evaluate(() => {
    const vis = (el: Element) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) !== 0 && r.width > 0 && r.height > 0;
    };
    const box = (name: string, el: Element) => { const q = el.getBoundingClientRect(); return { name, x: q.left, y: q.top, r: q.right, b: q.bottom }; };
    const pot = document.querySelector('[data-testid="pot"]');
    const bets = [...document.querySelectorAll('.bet')].filter(vis).map((el) => box(`bet ${(el as HTMLElement).dataset.testid}`, el));
    const others: { name: string; x: number; y: number; r: number; b: number }[] = [];
    document.querySelectorAll('.board > .card').forEach((el, i) => vis(el) && others.push(box(`board[${i}]`, el)));
    document.querySelectorAll('.seat:not(.empty) .tag').forEach((el, i) => vis(el) && others.push(box(`opp-tag[${i}]`, el)));
    document.querySelectorAll('.seat:not(.empty) .bust').forEach((el, i) => vis(el) && others.push(box(`opp-avatar[${i}]`, el)));
    document.querySelectorAll('.seat:not(.empty) .seat-cards').forEach((el, i) => vis(el) && others.push(box(`opp-cards[${i}]`, el)));
    document.querySelectorAll('.hero-cards').forEach((el) => vis(el) && others.push(box('my-hole-cards', el)));
    document.querySelectorAll('.hero-tag .tag').forEach((el) => vis(el) && others.push(box('hero-tag', el)));
    const stage = document.querySelector('.stage')!.getBoundingClientRect();
    return { pot: pot && vis(pot) ? box('pot', pot) : null, potText: pot?.textContent ?? '', bets, others, stage: { x: stage.left, r: stage.right, y: stage.top, b: stage.bottom } };
  });
}

test('wide pot + every opponent all-in bet: no bet pill touches the pot pill or leaves the screen, heads-up, 3, 6 and 9 seats, 1194x834 and 390x844', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: IPAD, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
  const page = await ctx.newPage();
  let current = CASES[0];
  let bar = true;
  let sock: { send: (m: string) => void } | null = null;
  const push = () => sock?.send(JSON.stringify({ t: 'table', table: fakeTable(current.n, current.bet, bar) }));
  await page.routeWebSocket(/\/ws$/, (ws) => {
    sock = ws;
    ws.onMessage((raw) => {
      const m = JSON.parse(String(raw));
      if (m.t === 'hello') {
        ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } }));
        push();
      } else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' }));
    });
  });
  await page.goto('/t/ABCDEFGHIJKLMNOP');
  const problems: string[] = [];
  const diag: string[] = [];
  for (const c of CASES) for (const withBar of [true, false]) {
    current = c;
    bar = withBar;
    push();
    for (const vp of [IPAD, PHONE]) {
      await page.setViewportSize(vp);
      await expect(page.locator('.bet')).toHaveCount(c.n);
      await page.waitForTimeout(700); // the pills' deal-in animation is .3 s
      const m = await boxes(page);
      const tag = `${c.n}-handed ${vp.width}x${vp.height} ${withBar ? 'action-bar' : 'no-bar'}`;
      if (process.env.POT_DIAG) console.log('POTPARTS', tag, JSON.stringify(await page.evaluate(() => { const p = document.querySelector('[data-testid="pot"]')!; const cs = getComputedStyle(p); return { font: cs.fontSize, pad: cs.padding, parts: [...p.childNodes].map((n) => (n.nodeType === 1 ? (n as Element).getBoundingClientRect().width : (() => { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect().width; })())) }; })));
      if (!m.pot) { problems.push(`${tag}: no pot pill`); continue; }
      console.log(`WIDEPOT ${tag} ${m.potText.trim()} pot=${f(m.pot)} bets=${m.bets.map((b) => b.name + f(b)).join(' ')}`);
      for (const b of m.bets) {
        if (hit(b, m.pot)) problems.push(`${tag}: ${b.name} ${f(b)} <-> pot ${f(m.pot)}`);
        if (b.x < m.stage.x || b.r > m.stage.r) problems.push(`${tag}: ${b.name} ${f(b)} outside the screen width`);
      }
      // Not asserted here (separate, older layout limits of crowded tables; listed in the log and in REPORT):
      for (let i = 0; i < m.bets.length; i++) for (let j = i + 1; j < m.bets.length; j++) if (hit(m.bets[i], m.bets[j])) diag.push(`${tag}: ${m.bets[i].name} <-> ${m.bets[j].name}`);
      for (const b of m.bets) for (const o of m.others) if (hit(b, o)) diag.push(`${tag}: ${b.name} ${f(b)} <-> ${o.name} ${f(o)}`);
      if (withBar) await page.screenshot({ path: join(SHOTS, `35-wide-pot-${c.label}-${vp.width}x${vp.height}.png`) });
    }
  }
  console.log(`WIDEPOT-OTHER (not asserted) ${diag.length}\n${diag.join('\n')}`);
  expect(problems, 'wide pot: bet pill touches the pot pill or leaves the screen').toEqual([]);
});
