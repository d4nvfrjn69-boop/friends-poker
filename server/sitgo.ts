// Sit & Go state and pure helpers. All chip movement stays in wallet.ts; the wiring is in game.ts.
import type { SngStatus } from '../shared/sitgo.ts';

export interface SngFinish {
  playerId: string;
  name: string;
  place: number;
  prize: number; // chips credited to the wallet (after the cap)
  clipped: number; // part of the prize that the chip cap cut off
}

export interface SngState {
  status: SngStatus;
  entry: number;
  seats: number;
  entrants: { playerId: string; name: string }[];
  level: number; // 0-based index into SNG_LEVELS
  levelEndsAt: number; // ms, server clock; 0 before the start
  startedAt: number;
  finish: SngFinish[]; // in order of elimination (last place first), the winner last
  paid: boolean; // prizes were paid (once)
}

export const escrowId = (tableId: string) => `escrow:sng:${tableId}`;
export const sngPayRef = (tableId: string) => `sng:${tableId}`;

/**
 * Places for the players who just busted. `aliveBefore` = players with chips at the start of the hand.
 * Several busts in one hand: the bigger stack at the start of that hand finishes higher; a tie goes to the lower seat number.
 */
export function assignPlaces(aliveBefore: number, busted: { playerId: string; start: number; seat: number }[]): { playerId: string; place: number }[] {
  const order = [...busted].sort((a, b) => b.start - a.start || a.seat - b.seat);
  const first = aliveBefore - order.length + 1;
  return order.map((b, i) => ({ playerId: b.playerId, place: first + i }));
}
