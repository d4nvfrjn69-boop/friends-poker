import { describe, it, expect } from 'vitest';
import { toastBottom, TOAST_BOTTOM_PX } from '../../client/src/ui/toastplace.ts';

describe('toast placement (Gork #36: never over the footer links or the play-money lines)', () => {
  it('free bottom spot: default', () => {
    expect(toastBottom(200, 40, 390, 844, [])).toBe(TOAST_BOTTOM_PX);
  });
  it('footer links at the bottom: the toast goes above them', () => {
    const links = { left: 30, right: 360, top: 790, bottom: 812 };
    const b = toastBottom(200, 40, 390, 844, [links]);
    expect(844 - b).toBeLessThanOrEqual(links.top - 4); // toast bottom edge above the links (with padding)
  });
  it('stacked footer lines: clears all of them', () => {
    const lines = [{ left: 30, right: 360, top: 700, bottom: 740 }, { left: 30, right: 360, top: 745, bottom: 760 }, { left: 30, right: 360, top: 790, bottom: 812 }];
    const b = toastBottom(200, 40, 390, 844, lines);
    const box = { top: 844 - b - 40, bottom: 844 - b };
    for (const l of lines) expect(box.bottom <= l.top - 4 || box.top >= l.bottom + 4).toBe(true);
  });
  it('no free spot: never over the legal / play-money lines when a button can take it instead', () => {
    const buttons = [{ left: 0, right: 390, top: 0, bottom: 700 }];
    const legal = [{ left: 0, right: 390, top: 720, bottom: 844 }];
    const b = toastBottom(200, 40, 390, 844, buttons, legal);
    expect(844 - b).toBeLessThanOrEqual(720 - 4);
  });
  it('bad input: default spot (fails safe)', () => {
    expect(toastBottom(NaN, 40, 390, 844, [])).toBe(TOAST_BOTTOM_PX);
    expect(toastBottom(200, 0, 390, 844, [])).toBe(TOAST_BOTTOM_PX);
  });
});
