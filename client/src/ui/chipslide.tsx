// Chip slide: when a betting round ends, the bet pills slide into the pot pill. Purely visual and display only: the pot pill
// keeps showing the server's pot (potTotal, live bets included) exactly as before, nothing here waits for or delays an action
// or a timer, and the server view is untouched and authoritative.
// A ghost is a copy of the bet pill that was on screen (same position, same amount); the live pill is already gone from the view.
//
// Uncalled bets: an uncalled bet that is returned must not slide into the pot. The view has no "returned" event: the only
// server flag is result.pots[].uncalled, and that exists only once a showdown is over (a fold-win is never flagged:
// finishByFold marks its single pot uncalled: false). What the view does carry is the server's committed amount of every
// seat in the round that ended, so the client applies the poker rule to those numbers: the part of a bet above the highest
// bet of any other player in that round was never called and goes back to that player. A returned bet slides back to that
// player's own stack (their seat tag), never into the pot.
// Fail closed: if the view is not clear about what happened (reconnect, missed messages, a bet that only shrank), nothing is
// animated.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { fmtChips } from '../../../shared/strings.ts';
import { art } from './art.ts';
import { betSlots } from './betpos.ts';


/** Slide time. */
export const CHIP_SLIDE_MS = 380;
/** A ghost whose animationend never arrives (hidden tab) is dropped after this long: about 2x the animation length. */
const GHOST_FALLBACK_MS = 2 * CHIP_SLIDE_MS;

export type GhostTarget = 'pot' | 'seat';

export interface Ghost {
  id: number;
  seat: number;
  amount: number;
  style: Record<string, string>;
  target: GhostTarget;
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const ORDER = ['preflop', 'flop', 'turn', 'river'];

/**
 * Did the bets in front of the players end between `prev` and `next`, and how?
 *  'street' = the hand went on to a later street: the server swept every bet into the pot, nothing is returned.
 *  'over'   = the hand ended (showdown or fold-win) with bets still in front of the players.
 *  null     = no, or not sure (different table/hand, reconnect, no hand before).
 */
export function endingOf(prev: any, next: any): 'street' | 'over' | null {
  if (!prev || !next || prev === next || prev.id !== next.id || prev.handNo !== next.handNo) return null;
  const ph = prev.hand, nh = next.hand;
  if (!ph || !nh || !ph.live) return null;
  const now = new Map<number, number>();
  for (const s of next.seats) if (s) now.set(s.seat, s.committed ?? 0);
  const ended = prev.seats.some((s: any) => s && s.committed > 0 && (now.get(s.seat) ?? 0) === 0);
  if (!ended) return null;
  // a bet that only got smaller is not something the client understands: animate nothing
  if (prev.seats.some((s: any) => s && (now.get(s.seat) ?? 0) > 0 && (now.get(s.seat) ?? 0) !== s.committed)) return null;
  // all-in runout: the round ended and the bets were swept, but the next street is dealt a moment later (same street here)
  if (nh.live) return ORDER.indexOf(nh.street) > ORDER.indexOf(ph.street) || (nh.pendingRunout && !ph.pendingRunout) ? 'street' : null;
  return next.result ? 'over' : null;
}

/**
 * Ghosts for every bet pill that was on screen in `prev` and is gone in `next`.
 * target 'pot'  = collected into the pot.
 * target 'seat' = uncalled, returned to that player: slides back to their own stack.
 * A pill that is partly uncalled gives two ghosts of the pill's size, one per destination, each showing its own part.
 */
export function endedBets(prev: any, next: any, portrait: boolean): Omit<Ghost, 'id'>[] {
  const ending = endingOf(prev, next);
  if (!ending) return [];
  const out: Omit<Ghost, 'id'>[] = [];
  for (const b of betSlots(prev, portrait)) {
    let uncalled = 0;
    if (ending === 'over') {
      const me = prev.seats.find((s: any) => s && s.seat === b.seat);
      // a player who folded cannot get a return
      if (me && me.inHand) {
        const others = prev.seats.filter((s: any) => s && s.seat !== b.seat).map((s: any) => s.committed ?? 0);
        uncalled = Math.max(0, b.committed - Math.max(0, ...others));
      }
    }
    if (uncalled > 0) out.push({ seat: b.seat, amount: uncalled, style: b.style, target: 'seat' });
    if (b.committed - uncalled > 0) out.push({ seat: b.seat, amount: b.committed - uncalled, style: b.style, target: 'pot' });
  }
  return out;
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
    // same layout only; reduced motion: no ghosts at all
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
  return { ghosts: ghosts.current, drop };
}

/** Two ghosts of one pill (called part + returned part) would lie exactly on top of each other. Stack them: the returned one
 *  sits just above the pill's place, the collected one just below, so both labels can be read. */
function stackSplit(ghosts: Ghost[]): { g: Ghost; dy: string }[] {
  return ghosts.map((g) => {
    const twin = ghosts.some((o) => o !== g && o.seat === g.seat);
    return { g, dy: twin ? (g.target === 'seat' ? '-16px' : '16px') : '' };
  });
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
      const target = el.dataset.target === 'seat' ? (document.querySelector(`[data-testid="stack-${el.dataset.seat}"]`) as HTMLElement | null) : pot;
      if (!target) {
        drop(Number(el.dataset.ghost));
        continue;
      }
      const a = el.getBoundingClientRect();
      const b = target.getBoundingClientRect();
      el.style.setProperty('--dx', b.left + b.width / 2 - (a.left + a.width / 2) + 'px');
      el.style.setProperty('--dy', b.top + b.height / 2 - (a.top + a.height / 2) + 'px');
      el.style.animation = `chip-slide ${CHIP_SLIDE_MS}ms cubic-bezier(.35,0,.7,.6) forwards`;
    }
  });
  return (
    <div ref={root} class="slide-ghosts" aria-hidden="true">
      {stackSplit(ghosts).map(({ g, dy }) => (
        <div key={g.id} class="bet bet-ghost" style={dy ? { ...g.style, marginTop: dy } : g.style} data-ghost={g.id} data-seat={g.seat} data-target={g.target} data-testid={`bet-ghost-${g.seat}${g.target === 'seat' ? '-back' : ''}`} onAnimationEnd={() => drop(g.id)}>
          <img class="chip-img" src={art('chip_pink')} alt="" />
          <span>{fmtChips(g.amount)}</span>
        </div>
      ))}
    </div>
  );
}
