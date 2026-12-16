// Checklist #37 (Dec 15, 2026): put each chip stack on the felt in front of its seat.
// In front = on the side of the seat that faces the middle of the table. When the seat has a bet in front of it, the stack
// goes next to that bet (players keep their chips by their bet); otherwise just past the seat's outermost part toward the middle.
// One measured pass for every size and player count: spots on a small grid around the preferred point are tried, nearest
// first; a spot must be on screen and must not touch cards, bets, name tags, avatars, the pot, banners, badges, won pills,
// the dealer button, your figure, quick-chat bubbles or other stacks. If nothing fits at full size, a smaller chip size is tried.
// The stack element stays inside its seat in the DOM; it is positioned against its offset parent.

type R = { left: number; top: number; right: number; bottom: number };
const rect = (e: Element): R => e.getBoundingClientRect();
const visible = (e: Element) => { const r = rect(e); const cs = getComputedStyle(e); return r.right - r.left > 0 && r.bottom - r.top > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
const hits = (a: R, b: R, pad = 2) => a.left < b.right + pad && a.right > b.left - pad && a.top < b.bottom + pad && a.bottom > b.top - pad;
const cx = (r: R) => (r.left + r.right) / 2;
const cy = (r: R) => (r.top + r.bottom) / 2;

function union(rs: R[]): R | null {
  if (!rs.length) return null;
  return { left: Math.min(...rs.map((r) => r.left)), top: Math.min(...rs.map((r) => r.top)), right: Math.max(...rs.map((r) => r.right)), bottom: Math.max(...rs.map((r) => r.bottom)) };
}

export function dockSeatStacks(stage: HTMLElement) {
  const stacks = [...stage.querySelectorAll<HTMLElement>('.seat-stack')];
  if (!stacks.length) return;
  const W = window.innerWidth, H = window.innerHeight;
  const felt = stage.querySelector('.felt');
  const fr = felt ? rect(felt) : rect(stage);
  const centre = { x: cx(fr), y: cy(fr) };
  const placed: R[] = [];
  const compact = !!stage.closest('.table-screen.compact');
  const portrait = !!stage.closest('.table-screen.portrait');
  // hero first, then seats in DOM order
  stacks.sort((a, b) => Number(!!b.closest('.hero')) - Number(!!a.closest('.hero')));
  for (const st of stacks) {
    const seatNo = Number(st.dataset.seat ?? '');
    const hero = !!st.closest('.hero');
    const seat = st.closest<HTMLElement>('.seat, .hero');
    if (!seat) continue;
    const levels = Math.max(1, Number(st.dataset.levels ?? 1));
    const own: R[] = [];
    for (const e of seat.querySelectorAll('.bust, .seat-cards, .tag, .hero-cards')) if (visible(e)) own.push(rect(e));
    const ownBox = union(own) ?? rect(seat);

    const obstacles: R[] = [];
    const add = (sel: string) => { for (const e of stage.querySelectorAll(sel)) if (visible(e) && !st.contains(e)) obstacles.push(rect(e)); };
    add('.dealer-btn');
    add('.card');
    add('.pot');
    add('.result');
    add('.tag-status');
    add('.won-pill');
    add('.tag');
    add('.tag-you');
    add('.tag-host');
    add('.bust');
    add('.hero-back');
    add('.bet:not(.bet-ghost)');
    add('.qc-bubble');
    for (const e of document.querySelectorAll('.action-bar, .bottom')) if (visible(e)) obstacles.push(rect(e));

    const bet = stage.querySelector<HTMLElement>('[data-testid="bet-' + seatNo + '"]');
    const betR = bet && visible(bet) ? rect(bet) : null;

    let dx = centre.x - cx(ownBox), dy = centre.y - cy(ownBox);
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;

    let chosen: { x: number; y: number; w: number; h: number } | null = null;
    const widths = compact ? [20, 18, 16] : portrait ? [26, 23, 20, 17] : [30, 26, 22, 19];
    outer: for (const w of widths) {
      const step = Math.max(3, Math.round(w * 0.24));
      const chipH = w * 0.9;
      const h = chipH + (levels - 1) * step;
      // preferred centre of the stack
      const prefs: { x: number; y: number }[] = [];
      if (betR) {
        // beside the bet, on the side facing the seat
        const sx = cx(ownBox) - cx(betR), sy = cy(ownBox) - cy(betR);
        if (Math.abs(sx) >= Math.abs(sy)) {
          const side = sx >= 0 ? 1 : -1;
          prefs.push({ x: side > 0 ? betR.right + 3 + w / 2 : betR.left - 3 - w / 2, y: cy(betR) });
          prefs.push({ x: cx(betR), y: betR.top - 3 - h / 2 });
          prefs.push({ x: cx(betR), y: betR.bottom + 3 + h / 2 });
          prefs.push({ x: side > 0 ? betR.left - 3 - w / 2 : betR.right + 3 + w / 2, y: cy(betR) });
        } else {
          const side = sy >= 0 ? 1 : -1;
          prefs.push({ x: cx(betR), y: side > 0 ? betR.bottom + 3 + h / 2 : betR.top - 3 - h / 2 });
          prefs.push({ x: betR.left - 3 - w / 2, y: cy(betR) });
          prefs.push({ x: betR.right + 3 + w / 2, y: cy(betR) });
        }
      }
      // just past the seat's own parts toward the middle
      const ex = Math.abs(dx) > 1e-3 ? (ownBox.right - ownBox.left) / 2 / Math.abs(dx) : Infinity;
      const ey = Math.abs(dy) > 1e-3 ? (ownBox.bottom - ownBox.top) / 2 / Math.abs(dy) : Infinity;
      const edge = Math.min(ex, ey);
      const along = edge + 4 + Math.max(Math.abs(dx) * w, Math.abs(dy) * h) / 2;
      prefs.push({ x: cx(ownBox) + dx * along, y: cy(ownBox) + dy * along });
      // the other three sides of the seat (outer side, above, below), used when the front is full (e.g. showdown banner)
      prefs.push({ x: ownBox.left - 4 - w / 2, y: cy(ownBox) });
      prefs.push({ x: ownBox.right + 4 + w / 2, y: cy(ownBox) });
      prefs.push({ x: cx(ownBox), y: ownBox.top - 4 - h / 2 });
      prefs.push({ x: cx(ownBox), y: ownBox.bottom + 4 + h / 2 });

      const cands: { x: number; y: number; d: number }[] = [];
      prefs.forEach((p, pi) => {
        for (let ox = -48; ox <= 48; ox += 6) for (let oy = -48; oy <= 48; oy += 6) {
          cands.push({ x: p.x + ox, y: p.y + oy, d: Math.hypot(ox, oy) + pi * 14 });
        }
      });
      // nearer to its own preferred point first; later preferred points pay a penalty; spots far from the seat pay too
      for (const c of cands) c.d += Math.max(0, Math.hypot(c.x - cx(ownBox), c.y - cy(ownBox)) - 90) * 0.5;
      cands.sort((a, b) => a.d - b.d);
      for (const c of cands) {
        const r = { left: c.x - w / 2, top: c.y - h / 2, right: c.x + w / 2, bottom: c.y + h / 2 };
        if (r.left < 1 || r.right > W - 1 || r.top < 1 || r.bottom > H - 1) continue;
        if (obstacles.some((o) => hits(r, o))) continue;
        if (placed.some((o) => hits(r, o))) continue;
        chosen = { x: r.left, y: r.top, w, h };
        break outer;
      }
    }
    if (!chosen) {
      const w = 16;
      const h = w * 0.9 + (levels - 1) * 3;
      chosen = { x: cx(ownBox) - w / 2, y: ownBox.bottom + 2, w, h };
      st.dataset.corner = 'fallback';
    } else st.dataset.corner = 'felt';
    st.style.setProperty('--chip-step', Math.max(3, Math.round(chosen.w * 0.24)) + 'px');
    st.style.width = chosen.w + 'px';
    st.style.height = chosen.h + 'px';
    const parent = (st.offsetParent as HTMLElement | null) ?? stage;
    const pr = parent.getBoundingClientRect();
    st.style.left = chosen.x - pr.left - parent.clientLeft + 'px';
    st.style.top = chosen.y - pr.top - parent.clientTop + 'px';
    st.style.right = 'auto';
    st.style.bottom = 'auto';
    st.style.transform = 'none';
    placed.push({ left: chosen.x, top: chosen.y, right: chosen.x + chosen.w, bottom: chosen.y + chosen.h });
  }
}
