// One place for the table's motion timings and sizes (card deal / flip / shine live in cardanim.ts and use these too).
// Display only: nothing here changes game state.

/** Cyan light trail behind a dealt card: this many fading echoes follow the card along its flight. */
export const TRAIL_ECHOES = 4;
/** Each echo starts this much later than the one in front of it. */
export const TRAIL_GAP_MS = 34;
/** Opacity of the first echo; each one behind it is fainter (peak / k). */
export const TRAIL_PEAK_OPACITY = 0.85;

/** Fold look. false (go-live, Woody option A, Dec 18 2026): the folded card fades and slides away (transform + opacity only).
 *  true: the old cyan particle dissolve with its blurred fold ghost. The particle code stays in the repo, switched off here,
 *  and comes back in the cleanup round. */
export const FOLD_PARTICLE_DISSOLVE = true; // follow-up Dec 18 evening: fold particles back on (Gork for Woody)
export const FOLD_SLIDE_MS = 600; // simple fold: fade + slide duration
export const FOLD_SLIDE_PX = 28; // simple fold: how far the card slides (toward the middle of the table)

/** Fold: the folded cards break into glowing cyan particles. */
export const DISSOLVE_MS = 700;
export const DISSOLVE_PARTICLES = 9; // per card (14 cost too much to paint at 1194x834 on hosted WebKit; 2 folded cards still show 18 > 8)
export const DISSOLVE_RISE_PX = 34; // how far the particles drift up

/** Hand result: chips slide from the pot to each winner's stack. */
export const POT_CHIP_MS = 560;
export const POT_CHIPS = 5; // chip discs per winner
export const POT_CHIP_GAP_MS = 70;
export const POT_ARC_PX = 26;
