// Pure No-Limit Texas Hold'em hand state machine. No I/O, no timers, no randomness
// (the deck is injected). All amounts are integer chips.
import { Card } from './cards.ts';
import { evaluate, CategoryKey } from './evaluate.ts';
export type { CategoryKey };

export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'complete';
export type ActionType = 'fold' | 'check' | 'call' | 'raise';

export interface HandPlayer {
  seat: number;
  stack: number; // chips behind
  committed: number; // this betting round
  total: number; // whole hand
  folded: boolean;
  allIn: boolean;
  acted: boolean;
  actedAt: number; // reopen counter value when last acted
  hole: Card[];
  lastAction: string | null;
}

export interface HandSetup {
  players: { seat: number; stack: number }[];
  button: number; // seat of the dealer button (must be one of players)
  smallBlind: number;
  bigBlind: number;
  deck: Card[]; // full shuffled deck, top = index 0
}

export interface PotResult {
  amount: number;
  eligible: number[];
  winners: number[];
  shares: Record<number, number>;
  handKey: CategoryKey | null;
  uncalled: boolean;
}

export interface HandResult {
  byFold: boolean;
  pots: PotResult[];
  won: Record<number, number>; // seat -> chips received
  shown: Record<number, Card[]>; // seat -> hole cards revealed
  best: Record<number, { key: CategoryKey; cards: Card[] }>;
}

export interface Legal {
  canFold: boolean;
  canCheck: boolean;
  canCall: boolean;
  callAmount: number;
  canRaise: boolean;
  minRaiseTo: number;
  maxRaiseTo: number;
}

export type ActResult = { ok: true } | { ok: false; error: string };

export class Hand {
  readonly players: HandPlayer[];
  readonly smallBlind: number;
  readonly bigBlind: number;
  readonly button: number;
  readonly sbSeat: number;
  readonly bbSeat: number;
  street: Street = 'preflop';
  board: Card[] = [];
  currentBet = 0;
  minRaise: number;
  lastFullBet = 0;
  reopen = 0; // increments on every full bet/raise
  toAct: number | null = null;
  result: HandResult | null = null;
  /** Display only: per seat, the uncalled chips of the betting round that just ended (0 = nothing returned). Set when a round
   *  ends (next street, fold-win, showdown); cleared when the next bet of a new round is posted. Never changes a stack: the
   *  returned chips are credited inside the hand result (fold-win: the winner's pot; showdown: the uncalled pot). */
  returned: Record<number, number> = {};
  /** The street of the betting round that `returned` belongs to. A view consumer must ignore `returned` when this is not the round it saw end. */
  returnedStreet: Street | null = null;
  runout = false; // board dealt without betting because players were all-in
  pendingRunout = false; // waiting for stepRunout() calls
  actions: { street: Street; seat: number; type: string; amount: number; to: number; allIn: boolean }[] = [];
  private deck: Card[];
  private deckPos = 0;

  constructor(s: HandSetup) {
    if (!Number.isSafeInteger(s.smallBlind) || !Number.isSafeInteger(s.bigBlind) || s.smallBlind < 1 || s.bigBlind < s.smallBlind)
      throw new Error('bad blinds');
    const ps = s.players.filter((p) => p.stack > 0).slice().sort((a, b) => a.seat - b.seat);
    if (ps.length < 2) throw new Error('need 2 players');
    if (new Set(ps.map((p) => p.seat)).size !== ps.length) throw new Error('dup seat');
    for (const p of ps) if (!Number.isSafeInteger(p.stack) || p.stack < 0) throw new Error('bad stack');
    if (!ps.some((p) => p.seat === s.button)) throw new Error('button not in hand');
    if (s.deck.length !== 52 || new Set(s.deck).size !== 52) throw new Error('bad deck');
    this.deck = s.deck.slice();
    this.smallBlind = s.smallBlind;
    this.bigBlind = s.bigBlind;
    this.minRaise = s.bigBlind;
    this.button = s.button;
    this.players = ps.map((p) => ({
      seat: p.seat, stack: p.stack, committed: 0, total: 0, folded: false, allIn: false,
      acted: false, actedAt: -1, hole: [], lastAction: null,
    }));
    if (ps.length === 2) {
      // Heads-up: button posts the small blind and acts first preflop, last after.
      this.sbSeat = this.button;
      this.bbSeat = this.nextSeat(this.button, () => true)!;
    } else {
      this.sbSeat = this.nextSeat(this.button, () => true)!;
      this.bbSeat = this.nextSeat(this.sbSeat, () => true)!;
    }
    // Deal two hole cards one at a time, starting left of the button.
    const order = this.orderFrom(this.button);
    for (let r = 0; r < 2; r++) for (const p of order) p.hole.push(this.draw());
    this.post(this.get(this.sbSeat)!, this.smallBlind, 'sb');
    this.post(this.get(this.bbSeat)!, this.bigBlind, 'bb');
    this.currentBet = Math.max(...this.players.map((p) => p.committed));
    this.lastFullBet = this.currentBet;
    const first = ps.length === 2 ? this.sbSeat : this.bbSeat;
    this.toAct = this.nextNeeding(first, ps.length === 2);
    if (this.toAct === null) this.endRound();
  }

  get(seat: number): HandPlayer | undefined {
    return this.players.find((p) => p.seat === seat);
  }

  /** Players in seat order starting with the first seat clockwise after `seat`. */
  orderFrom(seat: number): HandPlayer[] {
    const after = this.players.filter((p) => p.seat > seat);
    const before = this.players.filter((p) => p.seat <= seat);
    return [...after, ...before];
  }

  private nextSeat(seat: number, pred: (p: HandPlayer) => boolean): number | null {
    for (const p of this.orderFrom(seat)) if (pred(p)) return p.seat;
    return null;
  }

  private needsAction(p: HandPlayer): boolean {
    return !p.folded && !p.allIn && (!p.acted || p.committed < this.currentBet);
  }

  /** Next player needing action after `seat` (or including it when inclusive). */
  private nextNeeding(seat: number, inclusive = false): number | null {
    if (inclusive) {
      const p = this.get(seat);
      if (p && this.needsAction(p)) return seat;
    }
    return this.nextSeat(seat, (p) => this.needsAction(p));
  }

  private draw(): Card {
    if (this.deckPos >= this.deck.length) throw new Error('deck empty');
    return this.deck[this.deckPos++];
  }

  private post(p: HandPlayer, amount: number, label: string) {
    if (this.returnedStreet !== null) {
      // chips go in: a new betting round has started, last round's return is history (never reused for this round's sweep)
      this.returned = {};
      this.returnedStreet = null;
    }
    const a = Math.min(amount, p.stack);
    p.stack -= a;
    p.committed += a;
    p.total += a;
    if (p.stack === 0) p.allIn = true;
    p.lastAction = label;
    this.actions.push({ street: this.street, seat: p.seat, type: label, amount: a, to: p.committed, allIn: p.allIn });
  }

  get alive(): HandPlayer[] {
    return this.players.filter((p) => !p.folded);
  }

  get isComplete(): boolean {
    return this.street === 'complete';
  }

  /** Chips in the middle from finished betting rounds plus the current round. */
  get potTotal(): number {
    return this.players.reduce((s, p) => s + p.total, 0);
  }

  legal(seat: number): Legal | null {
    if (this.isComplete || this.toAct !== seat) return null;
    const p = this.get(seat)!;
    const toCall = Math.max(0, this.currentBet - p.committed);
    const callAmount = Math.min(toCall, p.stack);
    const othersCanRespond = this.players.some((o) => o !== p && !o.folded && !o.allIn);
    const reopened = !p.acted || p.actedAt < this.reopen;
    const maxRaiseTo = p.committed + p.stack;
    const canRaise = p.stack > toCall && reopened && othersCanRespond;
    const minRaiseTo = Math.min(this.currentBet + this.minRaise, maxRaiseTo);
    return {
      canFold: true,
      canCheck: toCall === 0,
      canCall: toCall > 0,
      callAmount,
      canRaise,
      minRaiseTo: canRaise ? minRaiseTo : 0,
      maxRaiseTo: canRaise ? maxRaiseTo : 0,
    };
  }

  /** Apply a player action. `amount` for raise is the total "raise to" for this round. */
  act(seat: number, type: ActionType, amount?: number): ActResult {
    if (this.isComplete) return { ok: false, error: 'handOver' };
    if (this.toAct !== seat) return { ok: false, error: 'notYourTurn' };
    const L = this.legal(seat)!;
    const p = this.get(seat)!;
    switch (type) {
      case 'fold':
        p.folded = true;
        p.lastAction = 'fold';
        this.actions.push({ street: this.street, seat, type: 'fold', amount: 0, to: p.committed, allIn: false });
        break;
      case 'check':
        if (!L.canCheck) return { ok: false, error: 'cannotCheck' };
        p.lastAction = 'check';
        this.actions.push({ street: this.street, seat, type: 'check', amount: 0, to: p.committed, allIn: false });
        break;
      case 'call': {
        if (!L.canCall) return { ok: false, error: 'cannotCall' };
        this.post(p, L.callAmount, 'call');
        if (p.allIn) p.lastAction = 'allin';
        break;
      }
      case 'raise': {
        if (!L.canRaise) return { ok: false, error: 'cannotRaise' };
        if (typeof amount !== 'number' || !Number.isSafeInteger(amount)) return { ok: false, error: 'badAmount' };
        if (amount > L.maxRaiseTo) return { ok: false, error: 'badAmount' };
        const isAllIn = amount === L.maxRaiseTo;
        if (amount <= this.currentBet) return { ok: false, error: 'badAmount' };
        if (amount < this.currentBet + this.minRaise && !isAllIn) return { ok: false, error: 'raiseTooSmall' };
        const inc = amount - this.currentBet;
        const wasBet = this.currentBet === 0;
        this.post(p, amount - p.committed, wasBet ? 'bet' : 'raise');
        if (inc >= this.minRaise) {
          this.minRaise = inc;
          this.lastFullBet = amount;
          this.reopen++;
        } else if (amount - this.lastFullBet >= this.minRaise) {
          // several short all-ins added up to a full raise: action reopens
          this.lastFullBet = amount;
          this.reopen++;
        }
        this.currentBet = amount;
        if (p.allIn) p.lastAction = 'allin';
        break;
      }
      default:
        return { ok: false, error: 'badAction' };
    }
    p.acted = true;
    p.actedAt = this.reopen;
    this.advanceFrom(seat);
    return { ok: true };
  }

  /** Turn timer expired: check if free, otherwise fold. */
  timeout(): ActResult {
    if (this.toAct === null) return { ok: false, error: 'handOver' };
    const L = this.legal(this.toAct)!;
    return this.act(this.toAct, L.canCheck ? 'check' : 'fold');
  }

  /** A player left the table or disconnected for good: fold now, in or out of turn. */
  forceFold(seat: number): void {
    const p = this.get(seat);
    if (!p || p.folded || this.isComplete) return;
    if (this.pendingRunout) {
      // All-in runout: chips are committed; a departing player's hand still plays out.
      return;
    }
    if (this.toAct === seat) {
      this.act(seat, 'fold');
      return;
    }
    p.folded = true;
    p.lastAction = 'fold';
    this.actions.push({ street: this.street, seat, type: 'fold', amount: 0, to: p.committed, allIn: false });
    if (this.alive.length === 1) this.finishByFold();
  }

  private advanceFrom(seat: number) {
    if (this.alive.length === 1) return this.finishByFold();
    const next = this.nextNeeding(seat);
    if (next !== null) {
      this.toAct = next;
      return;
    }
    this.endRound();
  }

  private endRound() {
    this.toAct = null;
    if (this.alive.length === 1) return this.finishByFold();
    this.captureReturned();
    for (const p of this.players) {
      p.committed = 0;
      p.acted = false;
      p.actedAt = -1;
    }
    this.currentBet = 0;
    this.lastFullBet = 0;
    this.minRaise = this.bigBlind;
    this.reopen = 0;
    const canBet = this.alive.filter((p) => !p.allIn).length;
    if (canBet < 2) {
      // No more betting possible: the board is dealt one street at a time by stepRunout().
      this.runout = true;
      this.pendingRunout = true;
      return;
    }
    if (this.street === 'river') return this.showdown();
    this.dealNextStreet();
    for (const p of this.players) if (!p.folded && !p.allIn) p.lastAction = null;
    this.toAct = this.nextNeeding(this.button);
  }

  /** Deal the next street of an all-in runout (or go to showdown after the river). */
  stepRunout(): boolean {
    if (!this.pendingRunout) return false;
    if (this.street === 'river') {
      this.pendingRunout = false;
      this.showdown();
      return true;
    }
    this.dealNextStreet();
    return true;
  }

  /** Run every remaining street at once (tests and tools). */
  finishRunout() {
    while (this.pendingRunout) this.stepRunout();
  }

  private dealNextStreet() {
    this.draw(); // burn
    if (this.street === 'preflop') {
      this.board.push(this.draw(), this.draw(), this.draw());
      this.street = 'flop';
    } else if (this.street === 'flop') {
      this.board.push(this.draw());
      this.street = 'turn';
    } else if (this.street === 'turn') {
      this.board.push(this.draw());
      this.street = 'river';
    }
  }

  private finishByFold() {
    this.captureReturned();
    const w = this.alive[0];
    const amount = this.potTotal;
    w.stack += amount;
    this.toAct = null;
    this.street = 'complete';
    this.result = {
      byFold: true,
      pots: [{ amount, eligible: [w.seat], winners: [w.seat], shares: { [w.seat]: amount }, handKey: null, uncalled: false }],
      won: { [w.seat]: amount },
      shown: {},
      best: {},
    };
  }

  /** The uncalled part of the betting round that is ending: the excess of the biggest bet of this round over the biggest bet
   *  of any other player. Only a player still in the hand can get it back; if the biggest bettor folded, nothing is returned.
   *  Uses this round's committed amounts (public bets only). */
  private captureReturned() {
    this.returned = {};
    this.returnedStreet = this.street;
    let top: HandPlayer | null = null;
    let second = 0;
    for (const p of this.players) {
      if (!top || p.committed > top.committed) {
        if (top) second = Math.max(second, top.committed);
        top = p;
      } else second = Math.max(second, p.committed);
    }
    if (top && !top.folded && top.committed > second) this.returned[top.seat] = top.committed - second;
  }

  /** Split contributions into main and side pots. Exported logic for tests. */
  static buildPots(players: { seat: number; total: number; folded: boolean }[]): { amount: number; eligible: number[] }[] {
    const rem = new Map(players.map((p) => [p.seat, p.total]));
    const pots: { amount: number; eligible: number[] }[] = [];
    while (true) {
      const live = players.filter((p) => !p.folded && rem.get(p.seat)! > 0);
      if (live.length === 0) break;
      const level = Math.min(...live.map((p) => rem.get(p.seat)!));
      let amount = 0;
      for (const p of players) {
        const take = Math.min(rem.get(p.seat)!, level);
        amount += take;
        rem.set(p.seat, rem.get(p.seat)! - take);
      }
      const eligible = live.map((p) => p.seat);
      const last = pots[pots.length - 1];
      if (last && last.eligible.length === eligible.length && last.eligible.every((s, i) => s === eligible[i])) last.amount += amount;
      else pots.push({ amount, eligible });
    }
    // Chips from folded players above every live contribution go to the last pot.
    const leftover = [...rem.values()].reduce((a, b) => a + b, 0);
    if (leftover > 0 && pots.length) pots[pots.length - 1].amount += leftover;
    return pots;
  }

  private showdown() {
    this.street = 'showdown';
    this.toAct = null;
    const alive = this.alive;
    const values = new Map(alive.map((p) => [p.seat, evaluate([...p.hole, ...this.board])]));
    const pots = Hand.buildPots(this.players);
    const won: Record<number, number> = {};
    const results: PotResult[] = [];
    const clockwise = this.orderFrom(this.button).map((p) => p.seat);
    for (const pot of pots) {
      let bestScore = -1;
      let winners: number[] = [];
      for (const s of pot.eligible) {
        const v = values.get(s)!.score;
        if (v > bestScore) {
          bestScore = v;
          winners = [s];
        } else if (v === bestScore) winners.push(s);
      }
      // Odd chips go one at a time to winners closest to the left of the button.
      winners.sort((a, b) => clockwise.indexOf(a) - clockwise.indexOf(b));
      const share = Math.floor(pot.amount / winners.length);
      let odd = pot.amount - share * winners.length;
      const shares: Record<number, number> = {};
      for (const w of winners) {
        const amt = share + (odd > 0 ? 1 : 0);
        if (odd > 0) odd--;
        shares[w] = amt;
        won[w] = (won[w] ?? 0) + amt;
        this.get(w)!.stack += amt;
      }
      const uncalled = pot.eligible.length === 1;
      results.push({ amount: pot.amount, eligible: pot.eligible, winners, shares, handKey: uncalled ? null : values.get(winners[0])!.key, uncalled });
    }
    const contested = results.some((r) => !r.uncalled);
    const shown: Record<number, Card[]> = {};
    const best: Record<number, { key: CategoryKey; cards: Card[] }> = {};
    if (contested)
      for (const p of alive) {
        shown[p.seat] = p.hole.slice();
        const v = values.get(p.seat)!;
        best[p.seat] = { key: v.key, cards: v.best };
      }
    this.street = 'complete';
    this.result = { byFold: false, pots: results, won, shown, best };
  }
}
