// Printed rank size of a face-up card, used by the layout check (tests/e2e/layout.ts) and unit-tested.
//
// IMAGE_RANK_HEIGHT_RATIO: height of the corner rank glyph divided by the card image height, for the approved white-face
// card art (client/public/styles/*/card_{As,Kh,Qd,Tc,7c,Ah,Jh,3c,4d}.png, each 512x716).
// Measured Dec 13, 2026 with Pillow: pixels of the rank colour (red #b0102a: R>110, R-G>60, R-B>40, G<110; or black
// #11111b: max(R,G,B)<70; alpha>=128) inside the top-left corner window x 15..30% of width, y 15..212. The window stops
// above the small suit under the rank (a blank gap separates them at about y 212-249), so only the rank glyph is counted.
// Bounding box top y=27 or 28, bottom y=211: glyph height 184 px (185 on Qd and Tc). 184 / 716 = 0.2570.
// The card image fills the card box (5:7 box, image 512:716, object-fit contain), so printed rank height =
// rendered card height x IMAGE_RANK_HEIGHT_RATIO.
export const IMAGE_RANK_HEIGHT_RATIO = 184 / 716;

export type RankSample = {
  card: string;
  /** true when the card shows the image art (class img and its <img> is displayed) */
  image: boolean;
  /** rendered card height in px (layout height) */
  cardHeight: number;
  /** computed font-size of the drawn rank span .cr, in px */
  rankFontPx: number;
};

/** Height of the rank as printed on screen. Image art: card height x glyph ratio. App-drawn card: the .cr font-size. */
export function printedRankPx(s: RankSample): number {
  const px = s.image ? s.cardHeight * IMAGE_RANK_HEIGHT_RATIO : s.rankFontPx;
  return Math.round(px * 10) / 10;
}
