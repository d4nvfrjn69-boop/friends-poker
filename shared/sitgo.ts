// Sit & Go fixed numbers (SITGO-SPEC.md). Play chips only. One place for every number; the server enforces them.
export const SNG_MIN_SEATS = 2;
export const SNG_MAX_SEATS = 6;
/** Entry options in daily play chips. */
export const ENTRY_OPTIONS = [250, 500, 1000, 2000] as const;
export const SNG_DEFAULT_ENTRY = 500;
/** Tournament (session) chips every player starts with. */
export const SNG_STACK = 3000;
export const SNG_TURN_SECONDS = 30;
/** Server-config default for one blind level; tests and e2e may shorten it with POKER_SNG_LEVEL_MS (never from a client). */
export const SNG_LEVEL_MS_DEFAULT = 240_000;
/** Fixed blind levels. The last level repeats. */
export const SNG_LEVELS: readonly { sb: number; bb: number }[] = [
  { sb: 25, bb: 50 },
  { sb: 50, bb: 100 },
  { sb: 100, bb: 200 },
  { sb: 150, bb: 300 },
  { sb: 200, bb: 400 },
  { sb: 300, bb: 600 },
  { sb: 400, bb: 800 },
  { sb: 600, bb: 1200 },
  { sb: 800, bb: 1600 },
  { sb: 1000, bb: 2000 },
];

/** End rule (SITGO-SPEC SNG-F8): after this many hands in a row in which no seated player acted themselves (everyone offline,
 *  timed out or auto-folded), the Sit & Go is cancelled and every entry is returned from the escrow. */
export const SNG_IDLE_HANDS = 10;
/** Hard cap (SITGO-SPEC SNG-F9): once the last blind level has run for this many level lengths (2 x 4 min = 8 min by default),
 *  the hand in progress is the last one; places for the players still in are by chip count, paid by the normal prize table. */
export const SNG_OVERTIME_LEVELS = 2;

export type SngStatus = 'registering' | 'running' | 'finished' | 'cancelled';

export const isEntry = (v: unknown): v is (typeof ENTRY_OPTIONS)[number] => typeof v === 'number' && (ENTRY_OPTIONS as readonly number[]).includes(v);
export const isSngSeats = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= SNG_MIN_SEATS && v <= SNG_MAX_SEATS;

/** Percent of the pool by finishing place. 2-3 players: winner takes all; 4-5: 65/35; 6: 50/30/20. */
export function payoutShares(players: number): number[] {
  if (!isSngSeats(players)) throw new Error('badPlayers');
  if (players <= 3) return [100];
  if (players <= 5) return [65, 35];
  return [50, 30, 20];
}

/** Prize in chips by place (index 0 = 1st). Pool = entry x players, no rake. Shares round down; the remainder goes to 1st. */
export function prizeAmounts(players: number, entry: number): number[] {
  const pool = players * entry;
  const out = payoutShares(players).map((p) => Math.floor((pool * p) / 100));
  out[0] += pool - out.reduce((a, b) => a + b, 0);
  return out;
}
