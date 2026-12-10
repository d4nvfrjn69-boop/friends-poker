// Sit & Go state and pure helpers. Table (SESSION) chips only: nothing here or in game.ts ever touches a daily (PLAY) balance.
// Chip movement stays in wallet.ts; the wiring is in game.ts.
import type { SngStatus } from '../shared/sitgo.ts';

export interface SngFinish {
  playerId: string;
  name: string;
  place: number;
}

export interface SngState {
  status: SngStatus;
  seats: number;
  entrants: { playerId: string; name: string }[];
  level: number; // 0-based index into SNG_LEVELS
  levelEndsAt: number; // ms, server clock; 0 before the start
  startedAt: number;
  finish: SngFinish[]; // in order of elimination (last place first), the winner last
  /** Hands in a row (up to the last one) in which no seated player acted themselves. Missing in states saved before r2 = 0. */
  idleHands?: number;
  /** Server time the overtime cap ends the game: set when the last blind level begins (its start + SNG_OVERTIME_LEVELS level
   *  lengths). Missing until then. The hand in progress at that time is the last one. */
  endsAt?: number;
  /** Why it ended: one player left, the overtime cap (places by chip count), or nobody played (cancelled, nothing recorded). */
  endReason?: 'lastPlayer' | 'timeCap' | 'idle';
}

/** Account-id prefix of the tournament escrow that builds before the table-chips-only change created (daily chips were held there).
 *  Nothing creates or touches such an account any more; recovery only logs a non-empty one (never credits it to anyone). */
export const LEGACY_ESCROW_PREFIX = 'escrow:sng:';

/**
 * Places for the players who just busted. `aliveBefore` = players with chips at the start of the hand.
 * Several busts in one hand: the bigger stack at the start of that hand finishes higher; a tie goes to the lower seat number.
 */
export function assignPlaces(aliveBefore: number, busted: { playerId: string; start: number; seat: number }[]): { playerId: string; place: number }[] {
  const order = [...busted].sort((a, b) => b.start - a.start || a.seat - b.seat);
  const first = aliveBefore - order.length + 1;
  return order.map((b, i) => ({ playerId: b.playerId, place: first + i }));
}

/**
 * Overtime cap: places for the players still in, by chip count. More chips finishes higher; equal chips -> lower seat number
 * higher (the same tie rule as SNG-F4). `firstPlace` is the best place still open (always 1 when the cap ends the game).
 */
export function rankByChips(players: { playerId: string; stack: number; seat: number }[], firstPlace = 1): { playerId: string; place: number }[] {
  return [...players].sort((a, b) => b.stack - a.stack || a.seat - b.seat).map((p, i) => ({ playerId: p.playerId, place: firstPlace + i }));
}
