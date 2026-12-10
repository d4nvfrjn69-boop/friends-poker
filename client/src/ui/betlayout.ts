// Bet pill placement, computed from the real boxes on the table (not from hand-tuned percentages).
// For every bet pill the pill is put on the line from its seat to the centre of the pot, just outside the seat's own box, as close to that line
// as there is free room: if the spot is taken (by a tag, a portrait, a card, the D, the pot, another pill ...) it slides further along the line
// and then sideways until it finds a spot where it touches nothing. All sizes are measured, so wide amounts, long names, the action bar
// and the compact seats are all handled by the same rule. Pure function (placeBets) + a thin DOM reader (measureTable).

export type Rect = { x: number; y: number; w: number; h: number };
export type BetIn = { seat: number; w: number; h: number; from: Rect };
export type Pos = { x: number; y: number }; // top-left corner of the pill, in stage pixels

const hit = (a: Rect, b: Rect, m: number) => a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m;
const overlapArea = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** Places the pills. `obstacles` = everything a pill must not touch. `stage` = the area the pills may use (0,0,w,h). `pot` = the point they aim at. */
export function placeBets(stage: { w: number; h: number }, obstacles: Rect[], pot: { x: number; y: number }, bets: BetIn[], margin = 3): Map<number, Pos> {
  const out = new Map<number, Pos>();
  const placed: Rect[] = [];
  // the pills nearest to the pot first: they have the least choice, the far ones can slide
  const order = [...bets].sort((a, b) => dist(a.from, pot) - dist(b.from, pot) || a.seat - b.seat);
  for (const b of order) {
    const c = { x: b.from.x + b.from.w / 2, y: b.from.y + b.from.h / 2 };
    let dx = pot.x - c.x, dy = pot.y - c.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) { dx = 0; dy = 1; } else { dx /= len; dy /= len; }
    const px = -dy, py = dx;
    const fits = (r: Rect) => r.x >= 2 && r.y >= 2 && r.x + r.w <= stage.w - 2 && r.y + r.h <= stage.h - 2;
    const at = (d: number, lat: number): Rect => ({ x: c.x + dx * d + px * lat - b.w / 2, y: c.y + dy * d + py * lat - b.h / 2, w: b.w, h: b.h });
    // nearest distance at which the pill clears its own seat's box
    let d0 = 0;
    while (d0 < 600 && hit(at(d0, 0), b.from, margin)) d0 += 2;
    let best: { r: Rect; cost: number } | null = null;
    let fallback: { r: Rect; cost: number } | null = null;
    for (let d = d0; d <= d0 + 360; d += 3) {
      for (let k = 0; k <= 40; k++) {
        const lat = k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 6;
        const r = at(d, lat);
        if (!fits(r)) continue;
        const cost = d - d0 + 1.6 * Math.abs(lat);
        if (best && cost >= best.cost) continue;
        let bad = false;
        for (const o of obstacles) if (hit(r, o, margin)) { bad = true; break; }
        if (!bad) for (const o of placed) if (hit(r, o, margin)) { bad = true; break; }
        if (!bad) { best = { r, cost }; continue; }
        // remember the least-bad spot in case nothing is free
        let area = 0;
        for (const o of obstacles) area += overlapArea(r, o);
        for (const o of placed) area += overlapArea(r, o);
        const fc = area * 50 + cost;
        if (!fallback || fc < fallback.cost) fallback = { r, cost: fc };
      }
    }
    const pick = best ?? fallback;
    const r = pick ? pick.r : at(d0, 0);
    placed.push(r);
    out.set(b.seat, { x: Math.round(r.x), y: Math.round(r.y) });
  }
  return out;
}
function dist(a: Rect, p: { x: number; y: number }) {
  return Math.hypot(a.x + a.w / 2 - p.x, a.y + a.h / 2 - p.y);
}

/** Reads the table from the page: the boxes of everything a pill must keep clear of, the pot, each seat's box and each pill's size. */
export function measureTable(stageEl: HTMLElement) {
  const sr = stageEl.getBoundingClientRect();
  const rel = (el: Element): Rect => {
    const r = el.getBoundingClientRect();
    return { x: r.left - sr.left, y: r.top - sr.top, w: r.width, h: r.height };
  };
  const shown = (el: Element) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return cs.visibility !== 'hidden' && cs.display !== 'none' && r.width > 0 && r.height > 0;
  };
  const obstacles: Rect[] = [];
  const seats = new Map<number, Rect>();
  const union = (a: Rect | undefined, b: Rect): Rect => {
    if (!a) return b;
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
  };
  const add = (el: Element, seat?: number) => {
    if (!shown(el)) return;
    const r = rel(el);
    obstacles.push(r);
    if (seat !== undefined) seats.set(seat, union(seats.get(seat), r));
  };
  const seatNo = (el: Element) => {
    const id = el.querySelector('[data-testid^="seat-"][data-name]')?.getAttribute('data-testid');
    return id ? Number(id.slice(5)) : undefined;
  };
  stageEl.querySelectorAll('.seat:not(.empty)').forEach((seat) => {
    const n = seatNo(seat);
    seat.querySelectorAll('.tag, .tag .dealer-btn, .tag .odds, .tag .tag-status, .tag .won-pill').forEach((e) => add(e, e.classList.contains('tag') ? n : undefined));
    seat.querySelectorAll('.bust').forEach((e) => add(e, n));
    seat.querySelectorAll('.seat-cards').forEach((e) => e.children.length && add(e, n));
    seat.querySelectorAll(':scope > .seat-won').forEach((e) => add(e));
  });
  stageEl.querySelectorAll('.hero-cards').forEach((e) => e.children.length && add(e));
  stageEl.querySelectorAll('.hero-back').forEach((e) => add(e));
  stageEl.querySelectorAll('.hero-tag .tag, .hero-tag .tag .dealer-btn, .hero-tag .tag .tag-status, .hero-tag .tag .won-pill').forEach((e) => add(e, e.classList.contains('tag') ? seatNo(e.parentElement!) : undefined));
  stageEl.querySelectorAll('.center .pill.pot, .center .board, .center > .result, .center > .status, .center > .odds-method, .center > button').forEach((e) => add(e));
  const potEl = stageEl.querySelector('.center .pill.pot') ?? stageEl.querySelector('.center .board') ?? stageEl.querySelector('.center');
  const pot = potEl ? { x: rel(potEl).x + rel(potEl).w / 2, y: rel(potEl).y + rel(potEl).h / 2 } : { x: sr.width / 2, y: sr.height / 2 };
  // the hero's own seat box (tag + cards) for the hero's pill
  const hero = new Map<number, Rect>();
  const heroTag = stageEl.querySelector('.hero-tag .tag');
  const heroCards = stageEl.querySelector('.hero-cards');
  if (heroTag) {
    const n = seatNo(heroTag.parentElement!);
    if (n !== undefined) {
      let r = rel(heroTag);
      if (heroCards && shown(heroCards)) r = union(r, rel(heroCards));
      hero.set(n, r);
    }
  }
  const pills: { seat: number; w: number; h: number }[] = [];
  stageEl.querySelectorAll<HTMLElement>('.bet:not(.bet-ghost)').forEach((e) => {
    const seat = Number((e.dataset.testid ?? '').replace('bet-', ''));
    if (Number.isInteger(seat)) pills.push({ seat, w: e.offsetWidth, h: e.offsetHeight });
  });
  return { stage: { w: sr.width, h: sr.height }, obstacles, pot, seats: new Map([...seats, ...hero]), pills };
}

/** What the pills are told: left / top in pixels of the stage. Also remembered, so the chip-slide ghosts start exactly where the pills were. */
export const placedBets = new Map<number, Record<string, string>>();
export function styleOfBet(seat: number): Record<string, string> | null {
  return placedBets.get(seat) ?? null;
}
