// Scoped ignore for the console error that the host page logs while the spec's own server is stopped for a restart
// (Paul r1 on pack 0532, blocking 1; approved shape):
//  - only on the host page,
//  - only between "stop begin" and "start ready" + 500 ms,
//  - only the exact WebKit message for a refused WebSocket to THIS spec's own server: ws://<host>:<port>/ws ... Connection refused.
// Every other console error still fails the test.
export type StopWindow = { from: number; to: number }; // to = Infinity until the restart is ready
export const WINDOW_TAIL_MS = 500;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** True when `text` is exactly the refused-WebSocket console error for ws://<host>:<port>/ws. */
export function isOwnServerWsRefused(text: string, host: string, port: number) {
  return new RegExp(`^WebSocket connection to 'ws://${esc(host)}:${port}/ws' failed: .*Connection refused\\s*$`).test(text);
}

/** True when this console error may be ignored: host page, inside the stop window (+500 ms), own server's refused WebSocket. */
export function ignoreRestartConsoleError(o: { isHostPage: boolean; at: number; text: string; win: StopWindow | null; host: string; port: number }) {
  if (!o.isHostPage || !o.win) return false;
  if (!(o.at >= o.win.from && o.at <= o.win.to + WINDOW_TAIL_MS)) return false;
  return isOwnServerWsRefused(o.text, o.host, o.port);
}
