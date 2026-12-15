// Big stacks (100M+): the short chips label gets wider and squeezes the name on compact tags, and on dense iPad
// landscape tags the full number can push a tag past the screen edge. One measured pass for every size:
// 1) compact tags whose name is cut: widen the tag toward the table centre until the name shows in full, capped by the
//    screen and by whatever sits beside it;
// 2) if the name is still cut, put the chips line under the name (two lines), with the tag only as wide as the wider line;
// 3) any tag past a screen edge is moved back inside.

type R = { left: number; top: number; right: number; bottom: number };
const rect = (e: Element): R => e.getBoundingClientRect();
const visible = (e: Element) => { const r = rect(e); const cs = getComputedStyle(e); return r.right - r.left > 0 && r.bottom - r.top > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
const EDGE = 3;
const cut = (nm: HTMLElement) => nm.scrollWidth - nm.clientWidth > 0.5;

function shiftX(tag: HTMLElement, dx: number) {
  const cur = Number(tag.dataset.fitDx ?? 0) + dx;
  tag.dataset.fitDx = String(cur);
  tag.style.translate = cur ? cur + 'px 0' : '';
}

function neighbours(stage: HTMLElement, tag: HTMLElement, t: R): R[] {
  const out: R[] = [];
  for (const o of stage.querySelectorAll('.seat > .tag, .hero-tag .tag, .card, .bet:not(.bet-ghost), .pot, .dealer-btn, .tag-status, .won-pill')) {
    if (o === tag || tag.contains(o) || o.contains(tag) || !visible(o)) continue;
    const r = rect(o);
    if (r.bottom <= t.top - 2 || r.top >= t.bottom + 2) continue;
    out.push(r);
  }
  return out;
}

export function fitTagNames(stage: HTMLElement) {
  const W = window.innerWidth, H = window.innerHeight;
  const tags = [...stage.querySelectorAll<HTMLElement>('.seat:not(.empty) > .tag, .hero-tag .tag')];
  for (const tag of tags) {
    tag.style.width = ''; tag.style.marginLeft = ''; tag.style.height = ''; tag.style.translate = '';
    tag.classList.remove('tag-stacked');
    delete tag.dataset.fitDx;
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
      // still cut: chips under the name
      const before = rect(tag);
      tag.style.width = ''; tag.style.marginLeft = '';
      tag.classList.add('tag-stacked');
      const nat = rect(tag);
      const chips = tag.querySelector<HTMLElement>('.tag-chips');
      const need = Math.ceil(Math.max(nm.scrollWidth, chips ? chips.scrollWidth : 0) + 4);
      const w = Math.max(nat.right - nat.left, need);
      const outer = leftSide ? before.left : before.right;
      let x0 = leftSide ? outer : outer - w;
      let cand = { left: x0, top: nat.top, right: x0 + w, bottom: nat.bottom };
      let room2 = leftSide ? W - EDGE - cand.right : cand.left - EDGE;
      for (const r of neighbours(stage, tag, cand)) {
        if (leftSide && r.left >= before.right - 1) room2 = Math.min(room2, r.left - cand.right - 3);
        if (!leftSide && r.right <= before.left + 1) room2 = Math.min(room2, cand.left - r.right - 3);
      }
      void room2;
      const below: R[] = [];
      for (const o of stage.querySelectorAll('.seat > .tag, .hero-tag .tag, .card, .bet:not(.bet-ghost), .pot, .tag-status, .won-pill')) {
        if (o === tag || tag.contains(o) || !visible(o)) continue;
        const r = rect(o);
        if (r.top >= nat.top + 4 && r.left < cand.right + 1 && r.right > cand.left - 1) below.push(r);
      }
      let limit = H - EDGE;
      for (const r of below) limit = Math.min(limit, r.top - 2);
      if (cand.bottom > limit || cut(nm)) {
        tag.classList.remove('tag-stacked');
        if (grow > 0) { tag.style.width = t.right - t.left + grow + 'px'; if (!leftSide) tag.style.marginLeft = -grow + 'px'; }
        continue;
      }
      tag.style.width = w + 'px';
      if (!leftSide) tag.style.marginLeft = before.right - w - before.left + 'px';
      else tag.style.marginLeft = '';
    }
  }
  for (const tag of tags) {
    const t = rect(tag);
    if (t.left < EDGE) shiftX(tag, EDGE - t.left);
    else if (t.right > W - EDGE) shiftX(tag, W - EDGE - t.right);
  }
}
