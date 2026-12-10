import { describe, expect, it } from 'vitest';
import { ignoreRestartConsoleError } from '../e2e/restart-window.ts';

const host = '172.30.0.2', port = 38237;
const refused = `WebSocket connection to 'ws://${host}:${port}/ws' failed: Could not connect to ${host}: Connection refused`;
const win = { from: 1000, to: 3000 };
const base = { isHostPage: true, at: 2000, text: refused, win, host, port };

describe('invite-restart scoped console ignore (Paul r1 on pack 0532, blocking 1)', () => {
  it('ignores the own-server refused WebSocket on the host page inside the window and up to 500 ms after start ready', () => {
    expect(ignoreRestartConsoleError(base)).toBe(true);
    expect(ignoreRestartConsoleError({ ...base, at: 3500 })).toBe(true);
    expect(ignoreRestartConsoleError({ ...base, win: { from: 1000, to: Infinity } })).toBe(true);
  });
  it('a refusal outside the window still fails (before stop begin, and after start ready + 500 ms)', () => {
    expect(ignoreRestartConsoleError({ ...base, at: 999 })).toBe(false);
    expect(ignoreRestartConsoleError({ ...base, at: 3501 })).toBe(false);
  });
  it('only the host page', () => {
    expect(ignoreRestartConsoleError({ ...base, isHostPage: false })).toBe(false);
  });
  it('only the own server: another host or port, or another path, still fails', () => {
    expect(ignoreRestartConsoleError({ ...base, text: "WebSocket connection to 'ws://127.0.0.1:59999/ws' failed: Could not connect to 127.0.0.1: Connection refused" })).toBe(false);
    expect(ignoreRestartConsoleError({ ...base, text: refused.replace(`:${port}/`, `:${port + 1}/`) })).toBe(false);
    expect(ignoreRestartConsoleError({ ...base, text: refused.replace('/ws\'', '/other\'') })).toBe(false);
  });
  it('only Connection refused, and no other console error', () => {
    expect(ignoreRestartConsoleError({ ...base, text: refused.replace('Connection refused', 'Connection reset') })).toBe(false);
    expect(ignoreRestartConsoleError({ ...base, text: 'some other app error' })).toBe(false);
    expect(ignoreRestartConsoleError({ ...base, text: 'prefix ' + refused })).toBe(false);
  });
  it('no window: nothing is ignored', () => {
    expect(ignoreRestartConsoleError({ ...base, win: null })).toBe(false);
  });
});
