import { describe, it, expect } from 'vitest';
import { printedRankPx, IMAGE_RANK_HEIGHT_RATIO } from '../card-rank.ts';
import { MIN_CARD_RANK_PX } from '../e2e/layout.ts';

describe('printed card rank size', () => {
  it('fails a small image card whose printed rank is under 13 px (compact phone seat card, 31 px tall)', () => {
    const px = printedRankPx({ card: 'Jh', image: true, cardHeight: 31, rankFontPx: 13.2 });
    expect(px).toBeLessThan(MIN_CARD_RANK_PX);
    expect(px).toBeCloseTo(31 * IMAGE_RANK_HEIGHT_RATIO, 1);
  });

  it('passes an app-drawn card whose rank is 13.1 px', () => {
    const px = printedRankPx({ card: 'Jh', image: false, cardHeight: 31, rankFontPx: 13.1 });
    expect(px).toBe(13.1);
    expect(px).toBeGreaterThanOrEqual(MIN_CARD_RANK_PX);
  });

  it('passes an image card tall enough for its printed rank (board card, 78 px tall)', () => {
    const px = printedRankPx({ card: 'Ah', image: true, cardHeight: 78, rankFontPx: 13 });
    expect(px).toBeGreaterThanOrEqual(MIN_CARD_RANK_PX);
  });

  it('keeps the 13 px minimum', () => {
    expect(MIN_CARD_RANK_PX).toBe(13);
  });
});
