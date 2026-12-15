// Checklist #37: dock each chip-stack image on a corner of its seat's name tag.
// One function for every size and player count: it measures the real boxes and picks the first corner, in a fixed order,
// that stays on screen and does not touch the dealer button, bets, cards, other tags, pot, result, status badges, won pills
// or other stacks. If no corner fits at full size, the image is tried smaller (never the text).

type R = { left: number; top: number; right: number; bottom: number };
const rect = (e: Element): R => e.getBoundingClientRect();
const visible = (e: Element) => { const r = rect(e); const cs = getComputedStyle(e); return r.right - r.left > 0 && r.bottom - r.top > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
const hits = (a: R, b: R, pad = 1) => a.left < b.right + pad && a.right > b.left - pad && a.top < b.bottom + pad && a.bottom > b.top - pad;

export const STACK_SIZES: [number, number][] = [[26, 20], [22, 16], [18, 14], [15, 11], [12, 9]];
export const CORNERS = ['top-outer', 'bottom-outer', 'top-inner', 'bottom-inner'] as const;

export function dockSeatStacks(stage: HTMLElement) {
  const stacks = [...stage.querySelectorAll<HTMLElement>('.seat-stack')];
  if (!stacks.length) return;
  const W = window.innerWidth, H = window.innerHeight;
  const placed: R[] = [];
  for (const st of stacks) {
    const tag = st.closest<HTMLElement>('.tag');
    if (!tag) continue;
    const t = rect(tag);
    const hero = !!st.closest('.hero-tag');
    const seatNo = Number((st.dataset.testid ?? '').replace('seat-stack-', ''));
    // outer side = away from the table centre; for the hero, never the side where the dealer button sits
    let outerLeft = (t.left + t.right) / 2 < W / 2;
    if (hero) {
      outerLeft = true;
      const d = tag.querySelector('.dealer-btn');
      if (d && visible(d)) outerLeft = (rect(d).left + rect(d).right) / 2 > (t.left + t.right) / 2;
    }
    const obstacles: R[] = [];
    const add = (sel: string) => { for (const e of stage.querySelectorAll(sel)) if (visible(e) && !st.contains(e)) obstacles.push(rect(e)); };
    add('.dealer-btn');
    add('.card');
    add('.pot');
    add('.result');
    add('.tag-status');
    add('.won-pill');
    add('.bet:not(.bet-ghost)');
    void seatNo;
    for (const o of stage.querySelectorAll('.tag')) if (o !== tag && visible(o)) obstacles.push(rect(o));
    let chosen: { x: number; y: number; w: number; h: number; corner: string } | null = null;
    for (const [w, h] of STACK_SIZES) {
      for (const corner of CORNERS) {
        const left = corner.endsWith('outer') ? outerLeft : !outerLeft;
        const top = corner.startsWith('top');
        const x = left ? t.left : t.right - w;
        const y = top ? t.top - h * 0.85 : t.bottom - h * 0.15;
        const r = { left: x, top: y, right: x + w, bottom: y + h };
        if (r.left < 0 || r.right > W || r.top < 0 || r.bottom > H) continue;
        if (obstacles.some((o) => hits(r, o))) continue;
        if (placed.some((o) => hits(r, o))) continue;
        chosen = { x, y, w, h, corner };
        break;
      }
      if (chosen) break;
    }
    if (!chosen) {
      const [w, h] = STACK_SIZES[STACK_SIZES.length - 1];
      chosen = { x: outerLeft ? t.left : t.right - w, y: t.top - h * 0.85, w, h, corner: 'top-outer-fallback' };
    }
    st.style.width = chosen.w + 'px';
    st.style.height = chosen.h + 'px';
    st.style.left = chosen.x - t.left - tag.clientLeft + 'px';
    st.style.top = chosen.y - t.top - tag.clientTop + 'px';
    st.style.right = 'auto';
    st.style.bottom = 'auto';
    st.style.transform = 'none';
    st.dataset.corner = chosen.corner;
    placed.push({ left: chosen.x, top: chosen.y, right: chosen.x + chosen.w, bottom: chosen.y + chosen.h });
  }
}
