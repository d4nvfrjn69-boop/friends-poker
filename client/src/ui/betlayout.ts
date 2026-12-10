// Bet pill placement, computed from the real boxes on the table (not from hand-tuned percentages).
// For every bet pill the pill is put on the line from its seat to the centre of the pot, just outside the seat's own box, as close to that line
// as there is free room: if the spot is taken (by a tag, a portrait, a card, the D, the pot, another pill ...) it slides further along the line
// and then sideways until it finds a spot where it touches nothing. All sizes are measured, so wide amounts, long names, the action bar
// and the compact seats are all handled by the same rule. Pure function (placeBets) + a thin DOM reader (measureTable).

export type Rect = { x: number; y: number; w: number; h: number };
export type BetIn = { seat: number; w: number; h: number; from: Rect; col?: 'left' | 'right' };
/** A seat's box, for the ownership rule: a pill must be nearer to its own seat than to any other seat. */
export type SeatBox = { seat: number; box: Rect };
export type Pos = { x: number; y: number }; // top-left corner of the pill, in stage pixels

const hit = (a: Rect, b: Rect, m: number) => a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m;
const overlapArea = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

const centre = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** Places the pills. `obstacles` = everything a pill must not touch. `stage` = the area the pills may use (0,0,w,h). `pot` = the point they aim at.
 *  `seats` = every seat's box (for the ownership rule). Two kinds of pills:
 *  - compact column seats (`col` = left / right; phone 6-9 players): the pill sits in its own seat's row, vertically centred on the seat, on the
 *    inner side of it (left column: just right of the seat, right column: just left of it). When the two pills of one row would collide, the caller
 *    is told (`tighten`) so it can make the pills slimmer (less padding / gap) and measure again; only if that is not enough does the pill fall
 *    back to the line-to-pot search.
 *  - all other seats: on the line from the seat to the pot, just outside the seat's box, sliding further along the line and then sideways.
 *  Every pill must also be nearer (centre distance) to its own seat than to any other seat. */
export function placeBets(stage: { w: number; h: number }, obstacles: Rect[], pot: { x: number; y: number }, bets: BetIn[], margin = 3, seats: SeatBox[] = [], deferRows = false): { pos: Map<number, Pos>; tighten: number[] } {
  const out = new Map<number, Pos>();
  const placed: Rect[] = [];
  const tighten: number[] = [];
  const fits = (r: Rect) => r.x >= 2 && r.y >= 2 && r.x + r.w <= stage.w - 2 && r.y + r.h <= stage.h - 2;
  const clear = (r: Rect) => !obstacles.some((o) => hit(r, o, margin)) && !placed.some((o) => hit(r, o, margin));
  const own = (r: Rect, seat: number) => {
    const me = seats.find((s) => s.seat === seat);
    if (!me) return true;
    const c = centre(r), a = centre(me.box);
    const dOwn = Math.hypot(a.x - c.x, a.y - c.y);
    return seats.every((s) => s.seat === seat || Math.hypot(centre(s.box).x - c.x, centre(s.box).y - c.y) > dOwn);
  };
  const put = (seat: number, r: Rect) => { placed.push(r); out.set(seat, { x: Math.round(r.x), y: Math.round(r.y) }); };

  // ---- compact column seats, row by row (a row = column seats whose vertical centres are within 6 px of each other)
  const cols = bets.filter((b) => b.col);
  const rows: BetIn[][] = [];
  for (const b of [...cols].sort((a, c) => centre(a.from).y - centre(c.from).y)) {
    const row = rows.find((rw) => Math.abs(centre(rw[0].from).y - centre(b.from).y) <= 6);
    if (row) row.push(b); else rows.push([b]);
  }
  const later: BetIn[] = bets.filter((b) => !b.col);
  for (const row of rows) {
    const gap = 4;
    const spot = (b: BetIn): Rect => {
      const cy = centre(b.from).y;
      const x = b.col === 'left' ? b.from.x + b.from.w + gap : b.from.x - gap - b.w;
      return { x, y: cy - b.h / 2, w: b.w, h: b.h };
    };
    const spots = row.map(spot);
    const ok = spots.every((r, i) => fits(r) && clear(r) && own(r, row[i].seat)) && !(spots.length === 2 && hit(spots[0], spots[1], margin));
    if (ok) { row.forEach((b, i) => put(b.seat, spots[i])); continue; }
    // the row does not fit as it is: ask for slimmer pills, and let the line-to-pot search place these pills if that is not enough
    for (const b of row) tighten.push(b.seat);
    // deferRows: the caller will make these pills slimmer and ask again; otherwise they fall back to the line-to-pot search
    if (!deferRows) later.push(...row);
  }

  // ---- the other seats: line from the seat to the pot
  const order = [...later].sort((a, b) => dist(a.from, pot) - dist(b.from, pot) || a.seat - b.seat);
  for (const b of order) {
    const c = centre(b.from);
    let dx = pot.x - c.x, dy = pot.y - c.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) { dx = 0; dy = 1; } else { dx /= len; dy /= len; }
    const px = -dy, py = dx;
    const at = (d: number, lat: number): Rect => ({ x: c.x + dx * d + px * lat - b.w / 2, y: c.y + dy * d + py * lat - b.h / 2, w: b.w, h: b.h });
    let d0 = 0;
    while (d0 < 600 && hit(at(d0, 0), b.from, margin)) d0 += 2;
    let best: { r: Rect; cost: number } | null = null;
    let fallback: { r: Rect; cost: number } | null = null;
    for (let d = d0; d <= d0 + 360; d += 3) {
      for (let k = 0; k <= 120; k++) { // up to 360 px sideways: a seat at the top centre has its free spots beside the board, not below it
        const lat = k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 6;
        const r = at(d, lat);
        if (!fits(r)) continue;
        const cost = d - d0 + 1.6 * Math.abs(lat);
        if (best && cost >= best.cost) continue;
        if (clear(r) && own(r, b.seat)) { best = { r, cost }; continue; }
        let area = 0;
        for (const o of obstacles) area += overlapArea(r, o);
        for (const o of placed) area += overlapArea(r, o);
        if (!own(r, b.seat)) area += 400; // a spot that belongs to another seat is a bad fallback
        const fc = area * 50 + cost;
        if (!fallback || fc < fallback.cost) fallback = { r, cost: fc };
      }
    }
    if (!best) {
      // the line-to-pot search found no spot that is free and belongs to this seat: look around the whole stage for the free spot that is
      // nearest to the seat (and belongs to it), e.g. just below a top side seat when the board fills the middle
      const sc = centre(b.from);
      let g: { r: Rect; cost: number } | null = null;
      for (let y = 2; y + b.h <= stage.h - 2; y += 3) {
        for (let x = 2; x + b.w <= stage.w - 2; x += 3) {
          const r: Rect = { x, y, w: b.w, h: b.h };
          if (!clear(r) || !own(r, b.seat)) continue;
          // distance from the seat, plus a penalty for spots on the far side of the seat (away from the pot): a pill belongs in front of its seat
          const vx = x + b.w / 2 - sc.x, vy = y + b.h / 2 - sc.y;
          const behind = vx * (pot.x - sc.x) + vy * (pot.y - sc.y) < 0;
          const cost = Math.hypot(vx, vy) + (behind ? 1000 : 0);
          if (!g || cost < g.cost) g = { r, cost };
        }
      }
      if (g) best = g;
    }
    const pick = best ?? fallback;
    put(b.seat, pick ? pick.r : at(d0, 0));
  }
  return { pos: out, tighten };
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
  const cols = new Map<number, 'left' | 'right'>();
  const boxes = new Map<number, Rect>();
  stageEl.querySelectorAll('.seat:not(.empty)').forEach((seat) => {
    const n = seatNo(seat);
    if (n !== undefined && shown(seat)) {
      // compact phone seats: the seat box also holds the status-badge row under the name; the pill's row is the portrait / cards / name part,
      // so the anchor leaves the badge row out (otherwise the bottom row's pills slide down onto the pot)
      const badge = seat.classList.contains('compact') ? seat.querySelector('.tag-status') : null;
      let r = rel(seat);
      if (badge && shown(badge)) {
        const b = rel(badge);
        if (b.y >= r.y + r.h - b.h - 2) r = { ...r, h: Math.max(0, b.y - 1 - r.y) };
      }
      boxes.set(n, r);
      if (seat.classList.contains('compact')) cols.set(n, seat.classList.contains('side-left') ? 'left' : 'right');
      // the whole seat box counts too (the portrait / cards / tag alone leave gaps inside it, and a pill must not sit in a seat)
      else obstacles.push(rel(seat));
    }
    seat.querySelectorAll('.tag, .tag .tag-text, .tag .dealer-btn, .tag .odds, .tag .tag-status, .tag .won-pill').forEach((e) => add(e, e.classList.contains('tag') ? n : undefined));
    seat.querySelectorAll('.bust').forEach((e) => add(e, n));
    seat.querySelectorAll('.seat-cards').forEach((e) => e.children.length && add(e, n));
    seat.querySelectorAll(':scope > .seat-won').forEach((e) => add(e));
  });
  stageEl.querySelectorAll('.hero-cards').forEach((e) => e.children.length && add(e));
  stageEl.querySelectorAll('.hero-back').forEach((e) => add(e));
  stageEl.querySelectorAll('.hero-tag .tag, .hero-tag .tag .dealer-btn, .hero-tag .tag .tag-status, .hero-tag .tag .won-pill').forEach((e) => add(e, e.classList.contains('tag') ? seatNo(e.parentElement!) : undefined));
  stageEl.querySelectorAll('.sng-bar').forEach((e) => add(e)); // the Sit & Go status bar: no pill under it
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
  for (const [n, r] of hero) boxes.set(n, r);
  return { stage: { w: sr.width, h: sr.height }, obstacles, pot, seats: new Map([...seats, ...hero]), pills, cols, boxes };
}

/** What the pills are told: left / top in pixels of the stage. Also remembered, so the chip-slide ghosts start exactly where the pills were. */
export const placedBets = new Map<number, Record<string, string>>();
export function styleOfBet(seat: number): Record<string, string> | null {
  return placedBets.get(seat) ?? null;
}

/** Slim level (0 = normal) of each bet pill, decided per compact row on every layout pass (see useBetLayout). The chip-slide ghosts read it
 *  when they are created, so a ghost looks exactly like the pill it replaces. */
export const betTight = new Map<number, number>();
export const MAX_TIGHT = 3;
export const tightClass = (seat: number) => (betTight.get(seat) ? ` bet-tight-${betTight.get(seat)}` : '');
