// Mocked-WebSocket table page for the layout tests (page.routeWebSocket): the client sends `hello`, the mock answers with `me`
// and the current table view; `show(view)` pushes a new table view. Shared by chipslide.spec.ts and winflash.spec.ts.
import type { Browser } from '@playwright/test';

const IPAD = { width: 1194, height: 834 };

export async function openMocked(browser: Browser, reducedMotion: boolean) {
  const ctx = await browser.newContext({ viewport: IPAD, deviceScaleFactor: 1, reducedMotion: reducedMotion ? 'reduce' : 'no-preference' });
  await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
  const page = await ctx.newPage();
  let current: unknown = null;
  let sock: { send: (m: string) => void; close: () => void } | null = null;
  const show = (table: unknown) => { current = table; sock?.send(JSON.stringify({ t: 'table', table })); };
  // quiet(view): change what the server would show next without sending it; drop(): the server closes the socket (the client reconnects)
  const quiet = (table: unknown) => { current = table; };
  const drop = () => sock?.close();
  const push = (msg: unknown) => sock?.send(JSON.stringify(msg)); // any server message, e.g. a quick-chat phrase
  await page.routeWebSocket(/\/ws$/, (ws) => {
    sock = ws;
    ws.onMessage((raw) => {
      const m = JSON.parse(String(raw));
      if (m.t === 'hello') {
        ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } }));
        if (current) show(current);
      } else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' }));
    });
  });
  await page.goto('/t/ABCDEFGHIJKLMNOP');
  return { page, show, quiet, drop, push };
}
