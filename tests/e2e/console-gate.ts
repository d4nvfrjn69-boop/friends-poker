// Test-only allowance (Paul's QA, approved by Gork/Woody): the invite-restart spec stops and starts a real server on purpose. While it is
// down the page's WebSocket reconnect logs one console error ("WebSocket connection ... failed ... Connection refused"). That ONE message is
// ignored ONLY inside the time window of the deliberate stop/start. Every other console error fails, and so does the same refusal outside
// the window (or on a page that was never part of a restart).
export const REFUSED_RE = /WebSocket connection[\s\S]*failed[\s\S]*Connection refused/i;

export class ConsoleGate {
  private windows: { from: number; to: number | null }[] = [];
  /** Console errors that count as failures. */
  failures: string[] = [];
  /** Refusals that were ignored because they fell inside a deliberate stop/start window (kept so a report can list them). */
  allowed: { text: string; at: number }[] = [];
  constructor(private now: () => number = Date.now, private tailMs = 1500) {}
  /** The deliberate server stop begins. */
  open(at = this.now()) {
    this.windows.push({ from: at, to: null });
  }
  /** The server is back (health check passed). A short tail covers a reconnect attempt that was already in flight. */
  close(at = this.now()) {
    const w = this.windows[this.windows.length - 1];
    if (w && w.to === null) w.to = at + this.tailMs;
  }
  inWindow(at: number): boolean {
    return this.windows.some((w) => at >= w.from && (w.to === null || at <= w.to));
  }
  /** Classify one console error message seen at time `at`. Returns true when it was ignored. */
  error(text: string, at = this.now()): boolean {
    if (REFUSED_RE.test(text) && this.inWindow(at)) {
      this.allowed.push({ text, at });
      return true;
    }
    this.failures.push(text);
    return false;
  }
}
