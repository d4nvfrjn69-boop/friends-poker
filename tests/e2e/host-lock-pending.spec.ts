// Host lock checkbox: a re-render before the server confirms the lock must not flip the box back.
// The host's server messages are held in the browser-side websocket route, so the lock reply cannot arrive; the table's
// 1 s render tick then re-renders the host panel with the old (unlocked) server state. Before the fix the controlled
// checkbox snapped back to unchecked and Playwright's check() failed with "Clicking the checkbox did not change its state".
import { test, expect } from '@playwright/test';
import type { WebSocketRoute } from '@playwright/test';
import { createKit, enter } from './friends-kit.ts';

test('host lock: checkbox stays as the host set it while the server reply is still on the way (lock and unlock)', async ({ browser }) => {
  const k = createKit('host-lock-pending');
  const host = await k.newPlayer(browser);
  const H = host.page;

  let holding = false;
  let toClient: WebSocketRoute | null = null;
  const held: (string | Buffer)[] = [];
  await H.routeWebSocket(/\/ws$/, (ws) => {
    const server = ws.connectToServer();
    toClient = ws;
    ws.onMessage((m) => server.send(m));
    server.onMessage((m) => {
      if (!holding) return ws.send(m);
      let msg: any = null;
      if (typeof m === 'string') { try { msg = JSON.parse(m); } catch {} }
      if (msg?.t === 'pong') ws.send(m);
      else held.push(m);
    });
  });
  const release = () => {
    holding = false;
    for (const m of held.splice(0)) toClient!.send(m);
  };

  await enter(H, '/', 'Ace');
  await H.getByTestId('table-name-input').fill('Friday Felt');
  await H.getByTestId('create').click();
  await expect(H.getByTestId('table-name')).toHaveText('Friday Felt');
  await H.getByTestId('menu').click();
  await H.getByTestId('host-open').click();
  const lock = H.getByTestId('lock');
  await expect(lock).not.toBeChecked();

  // lock while the reply is held: stays checked across the 1 s re-render tick, then the server confirms
  holding = true;
  await lock.check();
  await H.waitForTimeout(1300);
  await expect(lock).toBeChecked();
  release();
  await expect(lock).toBeChecked();

  // unlock the same way
  holding = true;
  await lock.uncheck();
  await H.waitForTimeout(1300);
  await expect(lock).not.toBeChecked();
  release();
  await expect(lock).not.toBeChecked();

  await k.closePlayer(host);
  await k.finish();
});
