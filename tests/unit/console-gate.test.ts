// The invite-restart allowance (tests/e2e/console-gate.ts): only the WebSocket-refused console error, only inside the deliberate stop/start window.
import { describe, it, expect } from 'vitest';
import { ConsoleGate, REFUSED_RE } from '../e2e/console-gate.ts';

const REFUSED = "WebSocket connection to 'ws://192.168.1.20:41234/ws' failed: Connection refused";
describe('console gate for the invite-restart spec', () => {
  it('ignores the refusal inside the stop/start window (and its short tail), nothing else', () => {
    const g = new ConsoleGate(() => 0, 1000);
    g.open(100);
    g.close(500); // window = 100..1500 (500 + 1000 tail)
    expect(g.error(REFUSED, 100)).toBe(true);
    expect(g.error(REFUSED, 900)).toBe(true);
    expect(g.error(REFUSED, 1500)).toBe(true);
    expect(g.failures).toEqual([]);
    expect(g.allowed.length).toBe(3);
  });
  it('an out-of-window refusal still fails: before the window, after the tail, and with no window at all', () => {
    const g = new ConsoleGate(() => 0, 1000);
    expect(g.error(REFUSED, 50)).toBe(false); // no window yet
    g.open(100);
    g.close(500);
    expect(g.error(REFUSED, 99)).toBe(false); // just before
    expect(g.error(REFUSED, 1501)).toBe(false); // just after the tail
    expect(g.failures.length).toBe(3);
    expect(g.allowed).toEqual([]);
    const none = new ConsoleGate();
    expect(none.error(REFUSED, Date.now())).toBe(false);
    expect(none.failures).toEqual([REFUSED]);
  });
  it('while the window is still open (server down) the refusal is ignored; every other error inside the window fails', () => {
    const g = new ConsoleGate(() => 0, 1000);
    g.open(100);
    expect(g.error(REFUSED, 100_000)).toBe(true);
    expect(g.error('Failed to load resource: the server responded with a status of 500', 200)).toBe(false);
    expect(g.error('TypeError: x is not a function', 200)).toBe(false);
    expect(g.error("WebSocket connection to 'ws://x/ws' failed: Unexpected response code: 502", 200)).toBe(false);
    expect(g.failures.length).toBe(3);
  });
  it('the matcher is exactly WebSocket + failed + Connection refused', () => {
    expect(REFUSED_RE.test(REFUSED)).toBe(true);
    expect(REFUSED_RE.test('Connection refused')).toBe(false);
    expect(REFUSED_RE.test('WebSocket connection to x failed: timeout')).toBe(false);
  });
});
