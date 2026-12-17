// Gork #36 (Dec 16): a toast must not cover what the player needs to read or tap. The reserved-name toast sat over the footer links
// (Privacy, Terms, Refund) and, on the phone, the "Play money" lines. The toast box is fixed and centred; this picks its height on
// screen: the lowest spot (from 24 px above the bottom, going up) where it touches no protected element. If there is no free spot it
// stays at the default bottom spot.

/** What a toast must never cover. */
export const TOAST_PROTECTED = '.footer p, .legal-links a, .badge, [data-testid="notice"], [data-testid="nobots"], button, input, select, textarea, a, h1, h2, label, .modal, .action-bar';
export const TOAST_BOTTOM_PX = 24;
const STEP_PX = 6;
const PAD_PX = 4;

type Box = { left: number; top: number; right: number; bottom: number };
const hit = (a: Box, b: Box) => a.left < b.right + PAD_PX && a.right > b.left - PAD_PX && a.top < b.bottom + PAD_PX && a.bottom > b.top - PAD_PX;

/** The legal / play-money lines weigh most when no spot is free: covering them is worse than covering a button for 4 s. */
export const TOAST_KEEP_CLEAR = '.footer p, .legal-links a, .badge, [data-testid="notice"], [data-testid="nobots"]';
const KEEP_WEIGHT = 1000;

/** Pure: the bottom offset (px) for a toast of size w x h in a viewport W x H. `blocked` boxes must not be touched; if no spot is free,
 *  the spot that covers the least weighted area wins (`keep` boxes weigh KEEP_WEIGHT times more), lowest first on a tie. */
export function toastBottom(w: number, h: number, W: number, H: number, blocked: Box[], keep: Box[] = []): number {
  if (!(w > 0) || !(h > 0) || !(W > 0) || !(H > 0)) return TOAST_BOTTOM_PX;
  const left = (W - w) / 2, right = left + w;
  const area = (a: Box, o: Box) => Math.max(0, Math.min(a.right, o.right + PAD_PX) - Math.max(a.left, o.left - PAD_PX)) * Math.max(0, Math.min(a.bottom, o.bottom + PAD_PX) - Math.max(a.top, o.top - PAD_PX));
  let best = TOAST_BOTTOM_PX, bestCost = Infinity;
  for (let b = TOAST_BOTTOM_PX; b + h <= H - 8; b += STEP_PX) {
    const box = { left, right, bottom: H - b, top: H - b - h };
    if (!blocked.some((o) => hit(box, o)) && !keep.some((o) => hit(box, o))) return b;
    const cost = blocked.reduce((c, o) => c + area(box, o), 0) + KEEP_WEIGHT * keep.reduce((c, o) => c + area(box, o), 0);
    if (cost < bestCost) { bestCost = cost; best = b; }
  }
  return best;
}

/** Places the toast container `el` (fixed, centred). */
export function placeToasts(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return;
  const W = window.innerWidth, H = window.innerHeight;
  const modal = !!document.querySelector('.modal');
  // with a dialog open the page behind it is dimmed: keep clear of the dialog's own field, buttons and text first
  const blocked = modal ? boxes(el, '.modal button, .modal input, .modal h2, .modal p, .modal label') : boxes(el, TOAST_PROTECTED);
  el.style.bottom = toastBottom(r.width, r.height, W, H, blocked, boxes(el, TOAST_KEEP_CLEAR)) + 'px';
}

function boxes(el: HTMLElement, sel: string): Box[] {
  const blocked: Box[] = [];
  for (const e of document.querySelectorAll(sel)) {
    if (el.contains(e)) continue;
    const b = e.getBoundingClientRect();
    const cs = getComputedStyle(e);
    if (b.width < 1 || b.height < 1 || cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.05) continue;
    blocked.push(b);
  }
  return blocked;
}
