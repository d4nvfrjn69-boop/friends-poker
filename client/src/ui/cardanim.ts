// Card animation: deal (fly from the dealer spot to each seat, staggered, slight arc + spin), 3D flip (hero hole cards, the
// board: flop's 3 together, then the turn, then the river; opponents' cards at showdown) and a gloss sweep ("shine") when a
// card lands and on the winning hand's cards.
//
// Display only, like the chip slide (chipslide.tsx) and the win flash (winflash.ts):
// - The server's view is the truth. Cards are always rendered in their real place from the view; the animation is a Web
//   Animation (transform / opacity only) on that real element, so it can never put a card anywhere else and never holds back
//   the action bar or any input (animating cards ignore taps: pointer-events none while they move).
// - A new table view while cards are still moving snaps them: every running card animation is finished at once, then the new
//   view's own changes (if any) animate. A dropped connection snaps too, and the first view after a (re)connect never animates
//   (store.tableFresh), so a reconnect shows the cards still, with no replay.
// - Reduced motion: nothing flies, spins, flips or sweeps; the cards are simply there.
// - Ghost elements (the back face shown during a flip, the shine band) live inside the card only while it animates. They go
//   away on finish / cancel, and a fallback timer (about 2x the longest animation) removes anything left (hidden tab).
// - Face-down cards: only the back art. The opponents' faces exist only when the server sends them (showdown).

import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { trailEchoes, dissolveAt, foldAway, chipsTo } from './motionfx.ts';
import { FOLD_PARTICLE_DISSOLVE, FOLD_SLIDE_MS, DISSOLVE_MS, POT_CHIP_MS, POT_CHIPS, POT_CHIP_GAP_MS } from './motion-config.ts';

export const DEAL_FLY_MS = 420;
export const FLIP_MS = 480; // board / showdown flip, 450-500 ms (Gork: slower so it reads as a turn, not a pop)
export const SHINE_MS = 750;
export const BOARD_GAP_MS = 660; // start-to-start: a turn / river after the card before it when they arrive in the same view (all-in runout): flip 480 + 180 ms pause
export const FLOP_STAGGER_MS = 150; // the flop's 3 cards turn one after the other, 150 ms apart
const ARC_PX = 34;
const PERSPECTIVE = 'perspective(700px)';

export type DealStep = { ck: string; seat: number; round: number; order: number; delay: number };
export type FlipStep = { ck: string; delay: number };
export interface CardPlan {
  deal: DealStep[];
  board: FlipStep[];
  reveal: FlipStep[];
  winShine: boolean; // the hand's result arrived live: sweep the winning cards (.card.neon)
  fold: number[]; // seats whose cards were folded in this view: their cards dissolve into particles
  potWin: number[]; // the result arrived live: chips slide from the pot to these winners' stacks
}
export const EMPTY_PLAN: CardPlan = { deal: [], board: [], reveal: [], winShine: false, fold: [], potWin: [] };

/** Time between two dealt cards: 120-150 ms, so each card's flight is seen on its own (Gork). */
export const DEAL_STAGGER_MS = 135;
export function dealStep(count: number): number {
  if (count <= 0) return 0;
  return DEAL_STAGGER_MS;
}

/** Seats that get cards, in dealing order: starting left of the button (next seat number after it), round the table. */
export function dealOrder(t: any): number[] {
  const seats: any[] = Array.isArray(t?.seats) ? t.seats : [];
  const n = seats.length;
  if (!n) return [];
  const btn = Number.isInteger(t.button) && t.button >= 0 ? t.button : n - 1;
  const out: number[] = [];
  for (let d = 1; d <= n; d++) {
    const i = (btn + d) % n;
    const s = seats[i];
    if (s && (Array.isArray(s.cards) ? s.cards.length > 0 : !!s.hasCards)) out.push(i);
  }
  return out;
}

/** Card key of a hole card on screen (data-ck): `h<seat>-<index>`; a board card: `b<index>`. */
export const holeKey = (seat: number, i: number) => `h${seat}-${i}`;
export const boardKey = (i: number) => `b${i}`;

const ORDER = ['preflop', 'flop', 'turn', 'river'];

/**
 * What changed between two views that should animate. Pure (unit tested). Empty when not sure: first view, other table,
 * the first view after a (re)connect, or a view that is not a live change of the same table.
 */
export function cardPlan(prev: any, next: any, fresh: boolean): CardPlan {
  if (fresh || !prev || !next || prev === next || prev.id !== next.id) return EMPTY_PLAN;
  const nh = next.hand, ph = prev.hand;
  const plan: CardPlan = { deal: [], board: [], reveal: [], winShine: false, fold: [], potWin: [] };
  // 1) a new hand was dealt: hole cards fly out, two rounds, one card per player per round
  if (nh?.live && next.handNo !== prev.handNo && Array.isArray(nh.board) && nh.board.length === 0) {
    const order = dealOrder(next);
    const count = order.length * 2;
    const step = dealStep(count);
    let k = 0;
    for (let round = 0; round < 2; round++)
      for (const seat of order) {
        plan.deal.push({ ck: holeKey(seat, round), seat, round, order: k, delay: k * step });
        k++;
      }
    return plan; // a new hand: nothing else of the old one can animate
  }
  if (next.handNo !== prev.handNo || !nh || !ph) return plan;
  // 2) board cards that came in this view: flop's 3 together, then turn, then river (runout: one after the other)
  const pb: string[] = Array.isArray(ph.board) ? ph.board : [];
  const nb: string[] = Array.isArray(nh.board) ? nh.board : [];
  if (nb.length > pb.length && pb.every((c, i) => nb[i] === c)) {
    for (let i = pb.length; i < nb.length; i++) {
      // the flop's 3 cards turn one after the other, FLOP_STAGGER_MS apart; a turn / river that arrived in the same view
      // (runout) starts BOARD_GAP_MS after the card before it, so each street has its own visible flip
      if (pb.length < 3) {
        const flopIdx = Math.min(i, 2);
        let delay = flopIdx * FLOP_STAGGER_MS;
        if (i >= 3) delay = 2 * FLOP_STAGGER_MS + (i - 2) * BOARD_GAP_MS;
        plan.board.push({ ck: boardKey(i), delay });
      } else {
        plan.board.push({ ck: boardKey(i), delay: (i - pb.length) * BOARD_GAP_MS });
      }
    }
  }
  // 3) showdown: an opponent whose cards were face down (no faces sent) now has faces
  const prevSeats: any[] = Array.isArray(prev.seats) ? prev.seats : [];
  const me = next.me?.seat;
  const boardWait = plan.board.length ? plan.board[plan.board.length - 1].delay + FLIP_MS : 0;
  for (const s of Array.isArray(next.seats) ? next.seats : []) {
    if (!s || s.seat === me || !Array.isArray(s.cards) || !s.cards.length) continue;
    const before = prevSeats[s.seat];
    if (before && before.playerId === s.playerId && !(Array.isArray(before.cards) && before.cards.length)) {
      s.cards.forEach((_: string, i: number) => plan.reveal.push({ ck: holeKey(s.seat, i), delay: boardWait })); // both cards turn together: one is never edge-on while the other shows its face
    }
  }
  // 4) the result arrived as a live change of this hand: the winning cards shine
  if (next.result && !prev.result && ph.live) {
    plan.winShine = true;
    plan.potWin = winnerSeats(next);
  }
  // 5) folds: a player who still had cards in the previous view folded in this one (same player, same hand)
  plan.fold = foldedSeats(prev, next);
  return plan;
}

export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

type Running = { anims: Animation[]; ghosts: HTMLElement[]; el: HTMLElement };

function center(r: DOMRect) {
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** The card's own resting transform (e.g. the hero's fanned cards), so every keyframe ends exactly on it. */
function baseTransform(el: HTMLElement): string {
  const tf = getComputedStyle(el).transform;
  return tf && tf !== 'none' ? ' ' + tf : '';
}

function ghostBack(el: HTMLElement): HTMLElement {
  const g = document.createElement('div');
  g.className = 'card-ghost-back';
  g.setAttribute('aria-hidden', 'true');
  el.appendChild(g);
  return g;
}

function shineEl(el: HTMLElement): { clip: HTMLElement; band: HTMLElement } {
  const clip = document.createElement('div');
  clip.className = 'card-shine';
  clip.setAttribute('aria-hidden', 'true');
  const band = document.createElement('i');
  clip.appendChild(band);
  el.appendChild(clip);
  return { clip, band };
}

/** The two sides of a flip swap at the 90 degree point (`at`, as a fraction of the animation, same timing and easing as the
 *  card's own turn). backface-visibility alone is not enough: WebKit can still draw a back-facing child of a card that is
 *  paused or held at its end, so the back ghost fades out and the face fades in (a hard step) exactly at 90 degrees. */
function sideSwap(el: HTMLElement, ghost: HTMLElement, at: number, timing: KeyframeAnimationOptions): Animation[] {
  const o = Math.min(0.999, Math.max(0, at));
  const out = [ghost.animate([{ opacity: 1, offset: 0 }, { opacity: 1, offset: o }, { opacity: 0, offset: Math.min(1, o + 0.001) }, { opacity: 0, offset: 1 }], { ...timing, fill: 'both' })];
  const face = el.querySelector<HTMLElement>(':scope > .card-lift');
  if (face) out.push(face.animate([{ opacity: 0, offset: 0 }, { opacity: 0, offset: o }, { opacity: 1, offset: Math.min(1, o + 0.001) }, { opacity: 1, offset: 1 }], { ...timing, fill: 'backwards' }));
  return out;
}

/** Seats that folded between two views of the same hand. Fail closed: anything odd gives no seat. */
export function foldedSeats(prev: any, next: any): number[] {
  if (!prev || !next || prev.id !== next.id || prev.handNo !== next.handNo || !Array.isArray(prev.seats) || !Array.isArray(next.seats)) return [];
  const out: number[] = [];
  for (const s of next.seats) {
    if (!s || !Number.isInteger(s.seat) || s.folded !== true) continue;
    const b = prev.seats[s.seat];
    if (!b || b.playerId !== s.playerId || b.folded !== false) continue;
    if ((Array.isArray(b.cards) && b.cards.length) || b.hasCards === true) out.push(s.seat);
  }
  return out;
}

/** Winning seats of a result, each once. Fail closed: a malformed result gives none. */
export function winnerSeats(t: any): number[] {
  const pots = t?.result?.pots;
  if (!Array.isArray(pots)) return [];
  const n = Array.isArray(t.seats) ? t.seats.length : 0;
  const out = new Set<number>();
  for (const p of pots) {
    if (!p || p.uncalled || !Array.isArray(p.winners)) continue;
    for (const w of p.winners) if (Number.isInteger(w) && w >= 0 && w < n && t.seats[w]) out.add(w);
  }
  return [...out];
}

/** Runs the plan on the elements in `root`. Returns the set of running records (for snap / cleanup). */
export class CardAnimator {
  running = new Set<Running>();
  private fallback = 0;

  snap() {
    for (const r of [...this.running]) {
      for (const a of r.anims) {
        try {
          a.finish();
        } catch {
          a.cancel();
        }
      }
      this.done(r);
    }
    clearTimeout(this.fallback);
  }

  private done(r: Running) {
    if (!this.running.has(r)) return;
    this.running.delete(r);
    for (const g of r.ghosts) g.remove();
    for (const a of r.anims) if (a.playState !== 'finished' && a.playState !== 'idle') a.cancel();
    if ([...this.running].some((o) => o.el === r.el)) return; // the same card still has another animation (a reveal + the win shine)
    r.el.style.removeProperty('will-change');
    delete r.el.dataset.anim;
    delete r.el.dataset.dealOrder;
  }

  private track(el: HTMLElement, kind: string, anims: Animation[], ghosts: HTMLElement[]) {
    const r: Running = { anims, ghosts, el };
    this.running.add(r);
    el.dataset.anim = kind;
    el.style.willChange = 'transform, opacity';
    let left = anims.length;
    const one = () => {
      left--;
      if (left <= 0) this.done(r);
    };
    for (const a of anims) {
      a.addEventListener('finish', one);
      a.addEventListener('cancel', one);
    }
    return r;
  }

  private armFallback(totalMs: number) {
    clearTimeout(this.fallback);
    this.fallback = window.setTimeout(() => this.snap(), Math.max(800, 2 * totalMs));
  }

  private shine(el: HTMLElement, delay: number, ghosts: HTMLElement[], anims: Animation[]) {
    const { clip, band } = shineEl(el);
    ghosts.push(clip);
    anims.push(
      band.animate(
        [
          { transform: 'translateX(-170%) rotate(24deg)', opacity: 0 },
          { transform: 'translateX(-110%) rotate(24deg)', opacity: 1, offset: 0.18 },
          { transform: 'translateX(110%) rotate(24deg)', opacity: 1, offset: 0.82 },
          { transform: 'translateX(170%) rotate(24deg)', opacity: 0 },
        ],
        { duration: SHINE_MS, delay, easing: 'ease-in-out', fill: 'backwards' },
      ),
    );
  }

  run(root: HTMLElement, plan: CardPlan, spinMore: boolean, prevRects: Map<string, DOMRect> = new Map(), prevCards: Map<string, HTMLElement> = new Map()) {
    let total = 0;
    const find = (ck: string) => root.querySelector<HTMLElement>(`.card[data-ck="${ck}"]`);
    // --- deal
    if (plan.deal.length) {
      const dealer = root.querySelector<HTMLElement>('.tag .dealer-btn') ?? root.querySelector<HTMLElement>('.board');
      const from = dealer ? center(dealer.getBoundingClientRect()) : null;
      for (const d of plan.deal) {
        const el = find(d.ck);
        if (!el || !from) continue;
        const rc = el.getBoundingClientRect();
        const to = center(rc);
        // the card starts small (scale .62) and may spin: keep its whole turning box on screen, whatever the dealer spot (Gork: a card
        // must never run off the screen edge, a D near the right edge of a phone put the start 17 px outside)
        const half = Math.hypot(rc.width, rc.height) * 0.5 * 0.62;
        let fx = Math.max(half, Math.min(window.innerWidth - half, from.x)), fy = Math.max(half, Math.min(window.innerHeight - half, from.y));
        // phone: your own cards must not cross your "Ace (You)" tag while they fly in (the D on your tag is at the right edge). When the start is
        // right of the tag's left edge, they fly from the middle of the board instead, which is left of the tag.
        const heroTag = el.closest('.hero-cards') && window.innerWidth <= 480 ? root.querySelector<HTMLElement>('.hero-tag .tag') : null;
        if (heroTag) {
          const tg = heroTag.getBoundingClientRect();
          if (fx + half > tg.left) {
            const board = root.querySelector<HTMLElement>('.board') ?? root.querySelector<HTMLElement>('.center');
            if (board) { const bc = center(board.getBoundingClientRect()); fx = Math.min(bc.x, tg.left - half - 4); fy = bc.y; }
          }
        }
        const dx = fx - to.x, dy = fy - to.y;
        const base = baseTransform(el);
        const faceUp = el.classList.contains('face');
        const spin = (spinMore ? 360 : 14) * (d.seat % 2 ? 1 : -1);
        const a0 = faceUp ? 180 : 0; // a face-up card (your own) flies face down and flips when it lands
        const tf = (x: number, y: number, r: number, s: number, ry: number) => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${r}deg) scale(${s}) ${PERSPECTIVE} rotateY(${ry}deg)${base}`;
        const fly = DEAL_FLY_MS;
        const dur = faceUp ? fly + FLIP_MS : fly;
        const land = fly / dur;
        const ghosts: HTMLElement[] = [];
        const kf: Keyframe[] = [
          { transform: tf(dx, dy, spin, 0.55, a0), opacity: 0, offset: 0 },
          { transform: tf(dx * 0.85, dy * 0.85 - ARC_PX * 0.4, spin * 0.8, 0.62, a0), opacity: 1, offset: land * 0.15 },
          { transform: tf(dx * 0.4, dy * 0.4 - ARC_PX, spin * 0.35, 0.85, a0), opacity: 1, offset: land * 0.55 },
          { transform: tf(0, 0, 0, 1, a0), opacity: 1, offset: land },
        ];
        if (faceUp) kf.push({ transform: tf(0, 0, 0, 1, 0), opacity: 1, offset: 1 });
        const timing: KeyframeAnimationOptions = { duration: dur, delay: d.delay, easing: 'cubic-bezier(.25,.6,.35,1)', fill: 'backwards' };
        const anims = [el.animate(kf, timing)];
        const echoes = trailEchoes(el, kf, timing, land);
        ghosts.push(...echoes.map((e) => e.el));
        anims.push(...echoes.map((e) => e.anim));
        if (faceUp) {
          const g = ghostBack(el);
          ghosts.push(g);
          anims.push(...sideSwap(el, g, land + (1 - land) / 2, timing));
        }
        this.shine(el, d.delay + dur - 60, ghosts, anims);
        this.track(el, faceUp ? 'deal flip' : 'deal', anims, ghosts);
        el.dataset.dealOrder = String(d.order);
        total = Math.max(total, d.delay + dur + SHINE_MS);
      }
    }
    // --- board flips and showdown reveals: same flip, in place
    const flip = (s: FlipStep, kind: string, lift: number) => {
      const el = find(s.ck);
      if (!el || !el.classList.contains('face')) return;
      const base = baseTransform(el);
      const tf = (y: number, sc: number, ry: number) => `translate(0px, ${y}px) rotate(0deg) scale(${sc}) ${PERSPECTIVE} rotateY(${ry}deg)${base}`;
      const g = ghostBack(el);
      const ghosts = [g];
      const timing: KeyframeAnimationOptions = { duration: FLIP_MS, delay: s.delay, easing: 'ease-out', fill: 'backwards' };
      const anims = [
        el.animate(
          [
            { transform: tf(-lift, 1, 180), opacity: 0.4, offset: 0 },
            { transform: tf(-lift * 0.6, 1.07, 90), opacity: 1, offset: 0.5 },
            { transform: tf(0, 1, 0), opacity: 1, offset: 1 },
          ],
          timing,
        ),
        ...sideSwap(el, g, 0.5, timing),
      ];
      this.shine(el, s.delay + FLIP_MS - 40, ghosts, anims);
      this.track(el, kind, anims, ghosts);
      total = Math.max(total, s.delay + FLIP_MS + SHINE_MS);
    };
    for (const s of plan.board) flip(s, 'flip board', 14);
    for (const s of plan.reveal) flip(s, 'flip reveal', 2);
    // --- the winning hand's cards shine (after any reveal flip)
    if (plan.winShine) {
      const wait = Math.max(0, ...plan.reveal.map((r) => r.delay + FLIP_MS), ...plan.board.map((b) => b.delay + FLIP_MS));
      root.querySelectorAll<HTMLElement>('.card.neon').forEach((el, i) => {
        const ghosts: HTMLElement[] = [];
        const anims: Animation[] = [];
        this.shine(el, wait + 120 + i * 60, ghosts, anims);
        this.track(el, el.dataset.anim ? el.dataset.anim + ' shine' : 'shine', anims, ghosts);
        total = Math.max(total, wait + 120 + i * 60 + SHINE_MS);
      });
    }
    // --- folds: the cards that were there in the last view break into cyan particles where they were
    for (const seat of plan.fold) {
      for (const [ck, rect] of prevRects) {
        if (!ck.startsWith('h' + seat + '-')) continue;
        const fx = FOLD_PARTICLE_DISSOLVE ? dissolveAt(rect, ck) : foldAway(prevCards.get(ck), rect, tableCentre(root));
        this.track(document.createElement('i'), 'dissolve', fx.anims, fx.els); // a detached tag: the particles are not part of any card
        total = Math.max(total, (FOLD_PARTICLE_DISSOLVE ? DISSOLVE_MS : FOLD_SLIDE_MS) + 200);
      }
    }
    // --- the pot slides to the winners (after the reveal flips, with the shine)
    if (plan.potWin.length) {
      const pot = root.querySelector<HTMLElement>('.pill.pot');
      const wait = Math.max(0, ...plan.reveal.map((r) => r.delay + FLIP_MS), ...plan.board.map((b) => b.delay + FLIP_MS));
      if (pot) for (const w of plan.potWin) {
        const target = root.querySelector<HTMLElement>(`[data-testid="seat-stack-${w}"]:not(.empty)`) ?? root.querySelector<HTMLElement>(`[data-testid="seat-stack-${w}"]`);
        if (!target) continue;
        const fx = chipsTo(pot.getBoundingClientRect(), target.getBoundingClientRect(), wait + 160);
        this.track(document.createElement('i'), 'potslide', fx.anims, fx.els);
        total = Math.max(total, wait + 160 + POT_CHIP_MS + POT_CHIPS * POT_CHIP_GAP_MS);
      }
    }
    if (this.running.size) this.armFallback(total);
  }
}

/** Where each card was in the last view (card key -> box), measured with no card animation running. Folds dissolve there. */
const lastRects = new Map<string, DOMRect>();
function measureCards(root: HTMLElement) {
  lastRects.clear();
  lastCards.clear();
  root.querySelectorAll<HTMLElement>('.card[data-ck]').forEach((el) => {
    lastRects.set(el.dataset.ck!, el.getBoundingClientRect());
    lastCards.set(el.dataset.ck!, el.cloneNode(true) as HTMLElement); // a copy of how the card looked, for the simple fold
  });
}
const lastCards = new Map<string, HTMLElement>();
/** Middle of the table (the felt if there is one, else the stage): the simple fold slides toward it. */
function tableCentre(root: HTMLElement): { x: number; y: number } {
  const b = (root.querySelector<HTMLElement>('.felt') ?? root).getBoundingClientRect();
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
}

/**
 * The table's card animations. Call once in the table screen with the current view; `root` is the stage element.
 * Runs before paint (layout effect), so a card never shows at its final spot for a frame before it flies there.
 */
export function useCardAnim(t: any, fresh: boolean, connOpen: boolean, portrait: boolean, root: HTMLElement | null, spinMore: boolean) {
  const anim = useRef<CardAnimator | null>(null);
  if (!anim.current) anim.current = new CardAnimator();
  const prev = useRef<{ t: any; portrait: boolean } | null>(null);
  useLayoutEffect(() => {
    const a = anim.current!;
    const p = prev.current;
    if (!t) {
      a.snap();
      prev.current = null;
      return;
    }
    if (p && p.t === t && p.portrait === portrait) return; // a re-render of the same view: nothing new
    a.snap(); // a new view (or a rotation) while cards move: snap them to the truth first
    prev.current = { t, portrait };
    if (!root || !p || p.portrait !== portrait || !connOpen || reducedMotion()) {
      if (root) measureCards(root);
      return;
    }
    const plan = cardPlan(p.t, t, fresh);
    const before = new Map(lastRects);
    const beforeCards = new Map(lastCards);
    measureCards(root); // the new view's cards at rest (nothing animates yet): where a later fold dissolves
    if (plan.deal.length || plan.board.length || plan.reveal.length || plan.winShine || plan.fold.length || plan.potWin.length) a.run(root, plan, spinMore, before, beforeCards);
  });
  useEffect(() => {
    if (!connOpen) anim.current?.snap(); // the socket dropped mid-animation: show the cards still
  }, [connOpen]);
  useEffect(() => () => anim.current?.snap(), []);
}
