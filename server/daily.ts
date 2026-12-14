// Free daily chips, enforced server-side by calendar date. The date always comes from the
// server clock; the guard refuses missing or invalid input (fail closed).
import { Store } from './db.ts';
import { Wallet, walletId } from './wallet.ts';

export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDay(day: unknown): day is string {
  if (typeof day !== 'string' || !DAY_RE.test(day)) return false;
  const d = new Date(day + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day;
}

/** Calendar day (YYYY-MM-DD) in the given IANA zone for a timestamp. */
export function dayKey(nowMs: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(nowMs));
}

export function canClaim(lastDaily: string | null, today: string): boolean {
  if (!isValidDay(today)) return false;
  if (lastDaily === null) return true;
  if (!isValidDay(lastDaily)) return false;
  return lastDaily < today;
}

export type ClaimResult = { ok: true; chips: number; amount: number } | { ok: false; error: string };

/** maxPerIpPerDay limits chip farming with extra accounts from one network. */
export function claimDaily(store: Store, wallet: Wallet, playerId: unknown, today: unknown, ip: unknown, maxPerIpPerDay: number): ClaimResult {
  if (typeof playerId !== 'string' || playerId.length === 0) return { ok: false, error: 'badRequest' };
  if (typeof ip !== 'string' || ip.length === 0) return { ok: false, error: 'badRequest' };
  if (!isValidDay(today)) return { ok: false, error: 'badDay' };
  return store.tx(() => {
    if (!store.player(playerId)) return { ok: false as const, error: 'noPlayer' };
    const last = store.lastDaily(playerId);
    if (!canClaim(last, today)) return { ok: false as const, error: 'alreadyClaimed' };
    if (store.dailyClaimsFromIp(ip, today) >= maxPerIpPerDay) return { ok: false as const, error: 'dailyIpLimit' };
    if (wallet.balance(walletId(playerId)) >= wallet.maxChipBalance) return { ok: false as const, error: 'atCap' };
    store.recordDaily(playerId, today, ip);
    const amount = wallet.daily(playerId, today);
    return { ok: true as const, chips: wallet.balance(walletId(playerId)), amount };
  });
}
