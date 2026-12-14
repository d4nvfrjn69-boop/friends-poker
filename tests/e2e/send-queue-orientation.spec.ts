// Hardening regressions (not the proven cause of gate 49389771443 job 4, which is still unproven):
//  1. send() used to drop a message silently when the socket was not open. Now it queues the message and sends it, in order
//     and once, after the socket reopens and signs in again. Approve (host) and a game action (sit) are both checked.
//  2. usePortrait only reacted to resize events. With resize / orientationchange / media-query change events and
//     ResizeObserver notifications suppressed, a switch from iPad to phone size must still reach the portrait layout and
//     keep every bet pill on screen.
import { test, expect, type Page, type WebSocketRoute } from '@playwright/test';
import { createKit, enter } from './friends-kit.ts';
import { fakeTable } from './fake-table.ts';

/** Routes the page's socket so the test can cut it and refuse reconnects until it lets them through. Records what the page sends. */
async function socketControl(page: Page) {
  const st = { block: false, live: null as WebSocketRoute | null, sent: [] as string[], refused: 0 };
  await page.routeWebSocket(/\/ws$/, (ws) => {
    if (st.block) {
      st.refused++;
      ws.close();
      return;
    }
    const server = ws.connectToServer();
    st.live = ws;
    ws.onMessage((m) => {
      st.sent.push(String(m));
      server.send(m);
    });
    server.onMessage((m) => ws.send(m));
  });
  return {
    st,
    cut: async () => {
      st.block = true;
      await st.live!.close();
      await expect(page.locator('.conn-banner')).toHaveCount(1);
    },
    restore: () => {
      st.block = false;
    },
    count: (t: string, extra: (m: any) => boolean = () => true) =>
      st.sent.filter((s) => {
        try {
          const m = JSON.parse(s);
          return m.t === t && extra(m);
        } catch {
          return false;
        }
      }).length,
  };
}

test('queued send: Approve and Sit clicked while the socket is down arrive exactly once after reconnect', async ({ browser }) => {
  const k = createKit('send-queue');
  const host = await k.newPlayer(browser);
  const H = host.page;
  const bee = await k.newPlayer(browser);
  const ctl = await socketControl(H);

  await enter(H, '/', 'Ace');
  await H.getByTestId('table-name-input').fill('Friday Felt');
  await H.getByTestId('create').click();
  await expect(H.getByTestId('table-name')).toHaveText('Friday Felt');
  await H.getByTestId('menu').click();
  await H.getByTestId('invite-open').click();
  const link = await H.getByTestId('invite-link').inputValue();
  await H.keyboard.press('Escape');
  await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });
  await enter(bee.page, link, 'Bee');

  // Approve while the host socket is down
  await H.getByTestId('menu').click();
  await H.getByTestId('host-open').click();
  await expect(H.getByTestId('approve-Bee')).toBeVisible();
  await ctl.cut();
  await H.getByTestId('approve-Bee').click();
  await H.waitForTimeout(1500); // at least one refused reconnect attempt
  expect(ctl.count('approve'), 'nothing reached the server while the socket was down').toBe(0);
  expect(ctl.st.refused, 'reconnect attempts were refused').toBeGreaterThan(0);
  ctl.restore();
  await expect(H.locator('.conn-banner')).toHaveCount(0, { timeout: 20000 });
  console.log('SENT', JSON.stringify(ctl.st.sent.map((x) => x.slice(0, 60))));
  if (!(await H.getByTestId('host').isVisible())) {
    await H.getByTestId('menu').click();
    await H.getByTestId('host-open').click();
  }
  console.log('ROWS', JSON.stringify(await H.evaluate(() => [...document.querySelectorAll('[data-testid="host"] .row')].map((r) => ((r as HTMLElement).dataset.testid ?? '') + ':' + (r.textContent ?? '').trim().slice(0, 30)))));
  await expect(H.getByTestId('member-Bee')).toBeVisible();
  await H.waitForTimeout(1000);
  expect(ctl.count('approve'), 'approve sent exactly once').toBe(1);
  await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });

  // Game action (sit) while the host socket is down
  await expect(H.getByTestId('sit-0')).toBeVisible();
  await ctl.cut();
  await H.getByTestId('sit-0').click();
  await H.waitForTimeout(1500);
  expect(ctl.count('sit'), 'sit not sent while down').toBe(0);
  ctl.restore();
  await expect(H.locator('.conn-banner')).toHaveCount(0, { timeout: 20000 });
  await expect(H.getByTestId('sit-0')).toHaveCount(0);
  await H.waitForTimeout(1000);
  expect(ctl.count('sit'), 'sit sent exactly once').toBe(1);
  console.log('SENDQ approve', ctl.count('approve'), 'sit', ctl.count('sit'), 'refused reconnects', ctl.st.refused);

  await k.closePlayer(host);
  await k.closePlayer(bee);
  await k.finish();
});

test('orientation: phone size reached without resize events still gets the portrait layout and on-screen bet pills', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1194, height: 834 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => {
    localStorage.setItem('fp.age18', 'yes');
    localStorage.setItem('fp.session', 'faketoken');
    // Suppress every orientation signal except the periodic re-check and renders.
    const drop = new Set(['resize', 'orientationchange']);
    const add = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (type: string, ...rest: any[]) {
      if (drop.has(type)) return;
      return (add as any).call(this, type, ...rest);
    };
    (window as any).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  });
  const page = await ctx.newPage();
  let sock: { send: (m: string) => void } | null = null;
  await page.routeWebSocket(/\/ws$/, (ws) => {
    sock = ws;
    ws.onMessage((raw) => {
      const m = JSON.parse(String(raw));
      if (m.t === 'hello') {
        ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } }));
        sock?.send(JSON.stringify({ t: 'table', table: fakeTable(2, 50000, true) }));
      } else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' }));
    });
  });
  await page.goto('/t/ABCDEFGHIJKLMNOP');
  await expect(page.locator('.bet')).toHaveCount(2);
  await expect(page.locator('.table-screen.landscape')).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.table-screen.portrait'), 'portrait layout after switching to phone size without resize events').toHaveCount(1, { timeout: 3000 });
  await page.waitForTimeout(400);
  const m = await page.evaluate(() => {
    const stage = document.querySelector('.stage')!.getBoundingClientRect();
    return {
      w: innerWidth,
      cls: document.querySelector('.table-screen')!.className,
      stage: [stage.left, stage.right],
      bets: [...document.querySelectorAll('.bet')].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; }),
    };
  });
  console.log('ORIENT', JSON.stringify(m));
  for (const [l, r] of m.bets) {
    expect(l >= m.stage[0] && r <= m.stage[1], `bet pill [${l}-${r}] on screen ${m.stage}`).toBe(true);
  }
  // and back to iPad size, still without resize events
  await page.setViewportSize({ width: 1194, height: 834 });
  await expect(page.locator('.table-screen.landscape')).toHaveCount(1, { timeout: 3000 });
  await ctx.close();
});
