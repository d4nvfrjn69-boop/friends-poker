// One place for the table's motion timings and sizes (card deal / flip / shine live in cardanim.ts and use these too).
// Display only: nothing here changes game state.

/** Cyan light trail behind a dealt card: this many fading echoes follow the card along its flight. */
export const TRAIL_ECHOES = 3;
/** Each echo starts this much later than the one in front of it. */
export const TRAIL_GAP_MS = 38;

/** Fold: the folded cards break into glowing cyan particles. */
export const DISSOLVE_MS = 700;
export const DISSOLVE_PARTICLES = 14; // per card
export const DISSOLVE_RISE_PX = 34; // how far the particles drift up

/** Hand result: chips slide from the pot to each winner's stack. */
export const POT_CHIP_MS = 560;
export const POT_CHIPS = 5; // chip discs per winner
export const POT_CHIP_GAP_MS = 70;
export const POT_ARC_PX = 26;
