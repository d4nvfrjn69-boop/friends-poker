// Sit & Go fixed numbers (SITGO-SPEC.md). Table (session) chips only: nothing is staked, no daily chips are used. One place for every number; the server enforces them.
export const SNG_MIN_SEATS = 2;
export const SNG_MAX_SEATS = 6;
/** Table (session) chips every player starts with. They exist only at that table and are reset when it ends. */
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
 *  timed out or auto-folded), the Sit & Go is cancelled (no places are recorded). */
export const SNG_IDLE_HANDS = 10;
/** Hard cap (SITGO-SPEC SNG-F9): once the last blind level has run for this many level lengths (2 x 4 min = 8 min by default),
 *  the hand in progress is the last one; places for the players still in are by table-chip count. */
export const SNG_OVERTIME_LEVELS = 2;

export type SngStatus = 'registering' | 'running' | 'finished' | 'cancelled';

export const isSngSeats = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= SNG_MIN_SEATS && v <= SNG_MAX_SEATS;

/** Sit & Go awards: cosmetic profile badges only (no chips, no value, never in the chip ledger). 1st place gets a trophy;
 *  2nd and 3rd get badges. No award for last place: the 2nd-place badge needs 3+ players, the 3rd-place badge needs 4+. */
export type SngAward = 'trophy1' | 'badge2' | 'badge3';
export const SNG_AWARDS: readonly SngAward[] = ['trophy1', 'badge2', 'badge3'];
export const isSngAward = (v: unknown): v is SngAward => typeof v === 'string' && (SNG_AWARDS as readonly string[]).includes(v);
export function awardFor(place: number, players: number): SngAward | null {
  if (place === 1 && players >= 2) return 'trophy1';
  if (place === 2 && players >= 3) return 'badge2';
  if (place === 3 && players >= 4) return 'badge3';
  return null;
}
/** Art keys in client/public/art/manifest.json. Placeholders (Yuri's awards art, not yet okayed by Woody): swap the art by dropping
 *  final/<key>.webp (or a new placeholder) with the same key; no code change. big = result screen, badge = profile. */
export const AWARD_ART: Record<SngAward, { big: string; badge: string }> = {
  trophy1: { big: 'award_first_trophy', badge: 'award_first_small' },
  badge2: { big: 'award_second_badge', badge: 'award_second_small' },
  badge3: { big: 'award_third_badge', badge: 'award_third_small' },
};
