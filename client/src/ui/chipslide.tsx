// Chip slide: when a betting round ends, the bet pills slide into the pot pill, and only then does the pot amount grow.
// Display only: the server view is untouched and authoritative, nothing here waits for or delays an action or a timer.
// A ghost is a copy of the bet pill that was on screen (same position, same amount); the live pill is already gone from the view.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { fmtChips } from '../../../shared/strings.ts';
import { art } from './art.ts';
import { betStyle } from './betpos.ts';

/** Slide time. The pot amount updates when the slide ends. */
export const CHIP_SLIDE_MS = 380;
/** A ghost whose animationend never arrives (hidden tab) is dropped after this long, so the pot can never stay stale. */
const GHOST_FALLBACK_MS = 3000;

export interface Ghost {
  id: number;
  seat: number;
  amount: number;
  style: Record<string, string>;
}

/** The bet pills the table shows for this view: seat, amount and position, in the same ring order as the render. */
export function betSlots(t: any, portrait: boolean): { seat: number; committed: number; style: Record<string, string> }[] {
  const n = t.seats.length;
  const seated = t.me.seat >= 0;
  const base = seated ? t.me.seat : 0;
  const order: number[] = [];
  for (let d = 0; d < n; d++) {
    const i = (base + d) % n;
    if (!seated || t.seats[i]) order.push(i);
  }
  const m = Math.max(order.length, 2);
  const out: { seat: number; committed: number; style: Record<string, string> }[] = [];
  order.forEach((i, k) => {
    const s = t.seats[i];
    if (!s || !s.committed) return;
    out.push({ seat: s.seat, committed: s.committed, style: betStyle(seated && i === t.me.seat ? 0 : k, m, portrait) });
  });
  return out;
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Ghosts for every bet pill that was on screen in `prev` and is gone (committed 0) in `next`, same hand and same layout. */
export function endedBets(prev: any, next: any, portrait: boolean): { seat: number; amount: number; style: Record<string, string> }[] {
  if (!prev || !next || prev === next || prev.id !== next.id || prev.handNo !== next.handNo) return [];
  const now = new Map<number, number>();
  for (const s of next.seats) if (s) now.set(s.seat, s.committed ?? 0);
  return betSlots(prev, portrait)
    .filter((b) => (now.get(b.seat) ?? 0) === 0)
    .map((b) => ({ seat: b.seat, amount: b.committed, style: b.style }));
}

/** Chips shown in the pot pill: the pot WITHOUT the bets that are still in front of the players or still sliding in. */
export function collectedPot(t: any, ghosts: Ghost[]): number {
  const h = t?.hand;
  if (!h) return 0;
  let live = 0;
  for (const s of t.seats) if (s) live += s.committed ?? 0;
  for (const g of ghosts) live += g.amount;
  return Math.max(0, h.potTotal - live);
}

export function useChipSlide(t: any, portrait: boolean) {
  const prev = useRef<{ t: any; portrait: boolean } | null>(null);
  const ghosts = useRef<Ghost[]>([]);
  const nextId = useRef(1);
  const [, redraw] = useState(0);
  const drop = (id: number) => {
    if (!ghosts.current.some((g) => g.id === id)) return;
    ghosts.current = ghosts.current.filter((g) => g.id !== id);
    redraw((x) => x + 1);
  };
  const p = prev.current;
  if (t && p && p.t !== t) {
    // same layout and same hand only; reduced motion: no ghosts at all, the pot updates at once
    if (p.portrait === portrait && !reducedMotion()) {
      const ended = endedBets(p.t, t, portrait);
      if (ended.length) ghosts.current = [...ghosts.current, ...ended.map((e) => ({ id: nextId.current++, ...e }))];
    }
  }
  if (t && (!p || p.t !== t || p.portrait !== portrait)) prev.current = { t, portrait };
  if (!t) prev.current = null;
  if (p && t && p.t.id !== t.id) ghosts.current = [];
  const timers = useRef(new Map<number, number>());
  useEffect(() => {
    for (const g of ghosts.current) {
      if (!timers.current.has(g.id)) timers.current.set(g.id, window.setTimeout(() => drop(g.id), GHOST_FALLBACK_MS));
    }
    for (const [id, tm] of timers.current) {
      if (!ghosts.current.some((g) => g.id === id)) {
        clearTimeout(tm);
        timers.current.delete(id);
      }
    }
  });
  useEffect(() => () => timers.current.forEach((tm) => clearTimeout(tm)), []);
  return { ghosts: ghosts.current, potShown: collectedPot(t, ghosts.current), drop };
}

/** Renders the ghosts inside .stage and starts their slide once they are in the document (they need measuring). */
export function SlideGhosts({ ghosts, drop }: { ghosts: Ghost[]; drop: (id: number) => void }) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const pot = document.querySelector('.pill.pot') as HTMLElement | null;
    const els = root.current?.querySelectorAll<HTMLElement>('.bet-ghost') ?? [];
    for (const el of els) {
      if (el.dataset.sliding) continue;
      el.dataset.sliding = '1';
      if (!pot) {
        drop(Number(el.dataset.ghost));
        continue;
      }
      const a = el.getBoundingClientRect();
      const b = pot.getBoundingClientRect();
      el.style.setProperty('--dx', b.left + b.width / 2 - (a.left + a.width / 2) + 'px');
      el.style.setProperty('--dy', b.top + b.height / 2 - (a.top + a.height / 2) + 'px');
      el.style.animation = `chip-slide ${CHIP_SLIDE_MS}ms cubic-bezier(.35,0,.7,.6) forwards`;
    }
  });
  return (
    <div ref={root} class="slide-ghosts" aria-hidden="true">
      {ghosts.map((g) => (
        <div key={g.id} class="bet bet-ghost" style={g.style} data-ghost={g.id} data-testid={`bet-ghost-${g.seat}`} onAnimationEnd={() => drop(g.id)}>
          <img class="chip-img" src={art('chip_pink')} alt="" />
          <span>{fmtChips(g.amount)}</span>
        </div>
      ))}
    </div>
  );
}
