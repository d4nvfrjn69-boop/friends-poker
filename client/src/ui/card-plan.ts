// Card animation plan: which cards deal, flip, reveal, fold or get the win shine between two table views.
// Pure view logic, no DOM. Moved unchanged from cardanim.ts in the cleanup round.
export const DEAL_FLY_MS = 420;
export const FLIP_MS = 480; // board / showdown flip, 450-500 ms (Gork: slower so it reads as a turn, not a pop)
export const SHINE_MS = 750;
export const BOARD_GAP_MS = 660; // start-to-start: a turn / river after the card before it when they arrive in the same view (all-in runout): flip 480 + 180 ms pause
export const FLOP_STAGGER_MS = 150; // the flop's 3 cards turn one after the other, 150 ms apart
export const ARC_PX = 34;
export const PERSPECTIVE = 'perspective(700px)';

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
