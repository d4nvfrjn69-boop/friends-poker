// Free daily chips, enforced server-side by calendar date. The date always comes from the
// server clock; the guard refuses missing or invalid input (fail closed).
import { Store, DAILY_CHIPS } from './db.ts';

export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDay(day: unknown): day is string {
  if (typeof day !== 'string' || !DAY_RE.test(day)) return false;
  const d = new Date(day + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day;
}

/** Calendar day (YYYY-MM-DD) in the given IANA zone for a timestamp. */
export function dayKey(nowMs: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(nowMs));
  return parts; // en-CA formats as YYYY-MM-DD
}

export type ClaimResult = { ok: true; chips: number; amount: number } | { ok: false; error: string };

export function canClaim(lastDaily: string | null, today: string): boolean {
  if (!isValidDay(today)) return false;
  if (lastDaily === null) return true;
  if (!isValidDay(lastDaily)) return false;
  return lastDaily < today;
}

export function claimDaily(store: Store, playerId: unknown, today: unknown): ClaimResult {
  if (typeof playerId !== 'string' || playerId.length === 0) return { ok: false, error: 'badRequest' };
  if (!isValidDay(today)) return { ok: false, error: 'badDay' };
  return store.tx(() => {
    const p = store.player(playerId);
    if (!p) return { ok: false as const, error: 'noPlayer' };
    if (p.last_daily !== null && !isValidDay(p.last_daily)) return { ok: false as const, error: 'badDay' };
    if (!canClaim(p.last_daily, today)) return { ok: false as const, error: 'alreadyClaimed' };
    store.addChips(playerId, DAILY_CHIPS);
    store.setLastDaily(playerId, today);
    return { ok: true as const, chips: store.player(playerId)!.chips, amount: DAILY_CHIPS };
  });
}
