// Seat positions of the table, and the list of bet pills for the chip slide. The bet pills' own places are computed in betlayout.ts from the
// real boxes on the table; the chip-slide ghosts start exactly where those pills were.
import { styleOfBet } from './betlayout.ts';

/** Phone tables with this many players (you included) or more use the compact seat: two columns of small seats down the sides. */
export const COMPACT_FROM = 6;
export const COMPACT_TO = 9;
export const compactSeats = (m: number, portrait: boolean) => portrait && m >= COMPACT_FROM && m <= COMPACT_TO;
/** iPad tables with this many players or more use the dense seat positions (hand-placed, see DENSE) and a narrower tag. */
export const DENSE_FROM = 8;
export const denseSeats = (m: number, portrait: boolean) => !portrait && m >= DENSE_FROM && m <= 9;
/** Someone who is only watching has no seat of their own: the compact / dense layouts leave your place at the bottom free, like a seated
 *  table with one more player, so the opponents' ring position k of m becomes k + 1 of m + 1. Everything else is laid out as before. */
export function ringFor(k: number, m: number, seated: boolean, portrait: boolean) {
  if (seated) return { k, m, special: true };
  if (compactSeats(m + 1, portrait) || denseSeats(m + 1, portrait)) return { k: k + 1, m: m + 1, special: true };
  return { k, m, special: false }; // watching a table too big for the special layouts: the plain ring
}
/** iPad, 8-9 players. Anchor (x%, y% of the stage) of each opponent seat, in ring order from the one next to you on the left; a seat is about
 *  128 x 186 px and is drawn 62% above its anchor. They are placed so that no seat touches another, the board, the pot or your cards at
 *  1194 x 834 with the action bar up (the shortest stage); `T` is the seat at the top centre, used when there are 7 opponents. */
const DENSE: Record<string, [number, number]> = { s1: [20, 82], s2: [6.5, 66], s3: [11, 26], s4: [33, 20], T: [50, 20], s5: [67, 20], s6: [89, 26], s7: [93.5, 66], s8: [80, 82] };
const DENSE_ORDER: Record<number, string[]> = {
  8: ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'],
  7: ['s1', 's2', 's3', 'T', 's6', 's7', 's8'],
};

/** Compact phone layout: rows of 58 px from the top of the stage; the left column gets the first half of the opponents (from the
 *  bottom row up), the right column the rest (from the top row down). So 8 opponents are 4 + 4, 5 opponents are 3 + 2. */
const COMPACT_ROW0 = 12; // was 4: the top compact row's shown cards with the 5 px win-flash ring reached under the top bar when the top seat is a shown split winner (Paul r1 on 0532 fixture fix, non-blocking 6)
const COMPACT_PITCH = 84; // rows: portrait/cards 34 + name tag 16 + status badge row 15 + gaps (was 58: the badge sat on the portrait)
export function compactSlot(k: number, m: number) {
  const opp = m - 1;
  const left = Math.ceil(opp / 2);
  if (k <= left) return { col: 'left' as const, row: left - k };
  return { col: 'right' as const, row: k - left - 1 };
}

/** Where the seat at ring position k of m players is: `x` / `y` in percent of the stage (the classes use them), `style` is what the seat gets.
 *  Normal seats sit on an ellipse; a seat at the very top never goes under the top bar (its top edge is at least 0).
 *  Compact seats sit in a column (see above): x in percent, top in px. */
export function seatPos(k: number, m: number, portrait: boolean, special = true) {
  if (special && compactSeats(m, portrait)) {
    const { col, row } = compactSlot(k, m);
    const x = col === 'left' ? 14.4 : 85.6; // seat 100 px wide: 6 px from the screen edge (room for the win-flash ring)
    const top = COMPACT_ROW0 + row * COMPACT_PITCH;
    // --compact-top: room kept free at the top of the stage (the Sit & Go status bar), set by the bet layout from the measured bar
    return { x, y: 10 + row * 8, style: { left: x + '%', top: `calc(var(--compact-top, 0px) + ${COMPACT_ROW0}px + ${row} * var(--compact-pitch, ${COMPACT_PITCH}px))` } as Record<string, string>, compact: true, dense: false };
  }
  if (special && denseSeats(m, portrait)) {
    const [x, y] = DENSE[DENSE_ORDER[m - 1][k - 1]];
    return { x, y, style: { left: x + '%', top: y + '%' } as Record<string, string>, compact: false, dense: true };
  }
  const a = Math.PI / 2 + (k * 2 * Math.PI) / m;
  const rx = portrait ? 41 : 43;
  const ry = portrait ? 40 : 41;
  const x0 = 50 + rx * Math.cos(a);
  // On a phone keep tags fully on screen.
  const x = portrait ? Math.max(24, Math.min(76, x0)) : x0;
  const y = 50 + ry * Math.sin(a);
  // a seat is drawn 62% of its height above its anchor: keep the anchor low enough that the top of the seat stays below the top bar
  // seat height: was 164 / 186; +5 on iPad (the --seat-* clearance tokens in app.css); phone tuned with the same tokens
  const minTop = Math.round((portrait ? 164 : 191) * 0.62) + 2;
  return { x, y, style: { left: x + '%', top: `max(${y}%, ${minTop}px)` } as Record<string, string>, compact: false, dense: false };
}

/** The bet pills the table shows for this view: seat, amount and the place each pill has now (see betlayout.ts). A pill whose place is
 *  not known yet is left out (so a chip slide never starts from the wrong spot). `styleOf` is injectable for tests. */
export function betSlots(t: any, styleOf: (seat: number) => Record<string, string> | null = styleOfBet): { seat: number; committed: number; style: Record<string, string> }[] {
  const out: { seat: number; committed: number; style: Record<string, string> }[] = [];
  for (const s of t.seats) {
    if (!s || !s.committed) continue;
    const style = styleOf(s.seat);
    if (style) out.push({ seat: s.seat, committed: s.committed, style });
  }
  return out;
}
