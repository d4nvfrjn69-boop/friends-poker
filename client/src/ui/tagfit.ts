// Name tags must show the whole nickname (up to 16 characters) at every size.
// One measured pass for every size, after every render:
// 1) compact tags (phone, 6+ players) whose name is cut: widen the tag toward the table centre until the name shows in full,
//    capped by the screen and by whatever sits beside it; if still cut, put the chips line under the name (two lines);
// 2) every tag whose name is still cut: let the name use the tag's own width, then widen the tag into free space on either
//    side (screen edge, other tags, cards, bets, pot, dealer button, badges, won pills, chip stacks), then shrink the name
//    in 0.5 px steps down to 11 px, then wrap the name onto two lines;
// 3) big stacks: chips line under the name on dense iPad tags is kept from the earlier pass;
// 4) any tag past a screen edge is moved back inside.

type R = { left: number; top: number; right: number; bottom: number };
const rect = (e: Element): R => e.getBoundingClientRect();
const visible = (e: Element) => { const r = rect(e); const cs = getComputedStyle(e); return r.right - r.left > 0 && r.bottom - r.top > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
const EDGE = 3;
const MIN_FONT = 11;
const cut = (nm: HTMLElement) => nm.scrollWidth - nm.clientWidth > 0.5;

function shiftX(tag: HTMLElement, dx: number) {
  const cur = Number(tag.dataset.fitDx ?? 0) + dx;
  tag.dataset.fitDx = String(cur);
  tag.style.translate = cur ? cur + 'px 0' : '';
}

const NEAR = '.seat > .tag, .hero-tag .tag, .card, .bet:not(.bet-ghost), .pot, .dealer-btn, .tag-status, .won-pill, .seat-stack, .result, .bust, .hero-back, .hero-cards';

function neighbours(stage: HTMLElement, tag: HTMLElement, t: R): R[] {
  const out: R[] = [];
  for (const o of stage.querySelectorAll(NEAR)) {
    if (o === tag || tag.contains(o) || o.contains(tag) || !visible(o)) continue;
    const r = rect(o);
    if (r.bottom <= t.top - 2 || r.top >= t.bottom + 2) continue;
    out.push(r);
  }
  return out;
}

/** Free space to widen the tag: returns [roomLeft, roomRight]. Own seat parts that sit above the tag (its avatar / cards) do not
 *  count, because widening keeps the tag on its row; parts beside it on the same row do. */
function roomFor(stage: HTMLElement, tag: HTMLElement): [number, number] {
  const W = window.innerWidth;
  const t = rect(tag);
  let left = t.left - EDGE, right = W - EDGE - t.right;
  for (const r of neighbours(stage, tag, t)) {
    if (r.left >= t.right - 1) right = Math.min(right, r.left - t.right - 3);
    else if (r.right <= t.left + 1) left = Math.min(left, t.left - r.right - 3);
    else {
      // overlaps horizontally already: only blocks if it is beside, not above/below; neighbours() already filtered rows
      if (r.right > t.left && r.left < t.left) left = 0;
      if (r.left < t.right && r.right > t.right) right = 0;
    }
  }
  return [Math.max(0, left), Math.max(0, right)];
}

function widen(stage: HTMLElement, tag: HTMLElement, nm: HTMLElement) {
  const t = rect(tag);
  const need = Math.ceil(nm.scrollWidth - nm.clientWidth + 1);
  if (need <= 0) return;
  const [rl, rr] = roomFor(stage, tag);
  const grow = Math.min(need, rl + rr);
  if (grow <= 0) return;
  // grow toward the side with more room first
  const toRight = Math.min(grow, rr);
  const toLeft = grow - toRight;
  tag.style.width = t.right - t.left + grow + 'px';
  tag.style.boxSizing = 'border-box';
  if (toLeft > 0) tag.style.marginLeft = (Number.parseFloat(tag.style.marginLeft || '0') || 0) - toLeft + 'px';
}

function fitOne(stage: HTMLElement, tag: HTMLElement) {
  const nm = tag.querySelector<HTMLElement>('.tag-name');
  if (!nm || !cut(nm)) return;
  nm.style.maxWidth = 'none';
  if (!cut(nm)) return;
  widen(stage, tag, nm);
  if (!cut(nm)) return;
  const base = Number.parseFloat(getComputedStyle(nm).fontSize);
  for (let fs = base - 0.5; fs >= MIN_FONT - 0.01; fs -= 0.5) {
    nm.style.fontSize = fs + 'px';
    if (!cut(nm)) return;
    widen(stage, tag, nm);
    if (!cut(nm)) return;
  }
  // last resort: two lines
  nm.classList.add('tag-name-wrap');
  tag.classList.add('tag-wrapped');
}

export function fitTagNames(stage: HTMLElement) {
  const W = window.innerWidth, H = window.innerHeight;
  const tags = [...stage.querySelectorAll<HTMLElement>('.seat:not(.empty) > .tag, .hero-tag .tag')];
  for (const tag of tags) {
    tag.style.width = ''; tag.style.marginLeft = ''; tag.style.height = ''; tag.style.translate = '';
    tag.classList.remove('tag-stacked', 'tag-wrapped');
    delete tag.dataset.fitDx;
    const nm = tag.querySelector<HTMLElement>('.tag-name');
    if (nm) { nm.style.maxWidth = ''; nm.style.fontSize = ''; nm.classList.remove('tag-name-wrap'); }
  }
  if (stage.closest('.table-screen.compact')) {
    for (const tag of tags) {
      if (!tag.closest('.seat')) continue;
      const nm = tag.querySelector<HTMLElement>('.tag-name');
      if (!nm || !cut(nm)) continue;
      let t = rect(tag);
      const leftSide = (t.left + t.right) / 2 < W / 2;
      let room = leftSide ? W - EDGE - t.right : t.left - EDGE;
      for (const r of neighbours(stage, tag, t)) {
        if (leftSide && r.left >= t.right - 1) room = Math.min(room, r.left - t.right - 3);
        if (!leftSide && r.right <= t.left + 1) room = Math.min(room, t.left - r.right - 3);
      }
      const grow = Math.max(0, Math.min(nm.scrollWidth - nm.clientWidth + 1, room));
      if (grow > 0) {
        tag.style.width = t.right - t.left + grow + 'px';
        if (!leftSide) tag.style.marginLeft = -grow + 'px';
      }
      if (!cut(nm)) continue;
      const before = rect(tag);
      tag.style.width = ''; tag.style.marginLeft = '';
      tag.classList.add('tag-stacked');
      const nat = rect(tag);
      const chips = tag.querySelector<HTMLElement>('.tag-chips');
      const need = Math.ceil(Math.max(nm.scrollWidth, chips ? chips.scrollWidth : 0) + 4);
      const w = Math.max(nat.right - nat.left, need);
      let limit = H - EDGE;
      void before; void limit;
      tag.style.width = w + 'px';
      if (!leftSide) tag.style.marginLeft = before.right - w - before.left + 'px';
      if (cut(nm)) { tag.classList.remove('tag-stacked'); tag.style.width = ''; tag.style.marginLeft = ''; }
    }
  }
  for (const tag of tags) fitOne(stage, tag);
  for (const tag of tags) {
    const t = rect(tag);
    if (t.left < EDGE) shiftX(tag, EDGE - t.left);
    else if (t.right > W - EDGE) shiftX(tag, W - EDGE - t.right);
  }
}
