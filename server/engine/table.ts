// Pure table model: seats, button movement, hand lifecycle, joining/leaving mid-hand.
import { Card } from './cards.ts';
import { Hand, ActionType, ActResult } from './hand.ts';
import { TableSettings } from './settings.ts';

export interface Seat {
  playerId: string;
  name: string;
  stack: number;
  sittingOut: boolean;
  leaving: boolean;
}

export interface Refund {
  playerId: string;
  chips: number;
}

export class Table {
  settings: TableSettings;
  pending: TableSettings | null = null;
  seats: (Seat | null)[] = Array(9).fill(null);
  button = -1;
  hand: Hand | null = null;
  handNo = 0;
  /** seat -> playerId of who is in the current hand (identity guard). */
  handIds = new Map<number, string>();

  constructor(settings: TableSettings) {
    this.settings = settings;
  }

  seatOf(playerId: string): number {
    return this.seats.findIndex((s) => s?.playerId === playerId);
  }

  /** Total chips owned by seated players including chips committed in the current hand. */
  chipsOnTable(): number {
    if (!this.hand) return this.seats.reduce((a, s) => a + (s?.stack ?? 0), 0);
    let t = 0;
    for (let i = 0; i < 9; i++) {
      const s = this.seats[i];
      const hp = this.hand.get(i);
      if (hp && this.handIds.get(i)) t += hp.stack + (this.hand.isComplete ? 0 : hp.total);
      else if (s) t += s.stack;
    }
    return t;
  }

  sit(playerId: string, name: string, seat: number, stack: number): ActResult {
    const max = Math.min(this.settings.maxSeats, this.pending?.maxSeats ?? 9);
    if (!Number.isInteger(seat) || seat < 0 || seat >= max) return { ok: false, error: 'badSeat' };
    if (this.seatOf(playerId) >= 0) return { ok: false, error: 'alreadySeated' };
    if (this.seats[seat]) return { ok: false, error: 'seatTaken' };
    if (!Number.isSafeInteger(stack) || stack <= 0) return { ok: false, error: 'badAmount' };
    this.seats[seat] = { playerId, name, stack, sittingOut: false, leaving: false };
    return { ok: true };
  }

  inHand(seat: number): boolean {
    return !!this.hand && !this.hand.isComplete && !!this.hand.get(seat) && !this.hand.get(seat)!.folded;
  }

  /** Leave the seat. Mid-hand the player is folded and paid out when the hand ends. */
  stand(playerId: string): Refund | null {
    const i = this.seatOf(playerId);
    if (i < 0) return null;
    const s = this.seats[i]!;
    if (this.hand && !this.hand.isComplete && this.hand.get(i)) {
      this.hand.forceFold(i);
      s.leaving = true;
      return null; // refund happens in finishHand()
    }
    this.seats[i] = null;
    return { playerId, chips: s.stack };
  }

  /** Add chips to a seated player's stack between hands. */
  addChips(playerId: string, chips: number): ActResult {
    const i = this.seatOf(playerId);
    if (i < 0) return { ok: false, error: 'notSeated' };
    if (this.hand && !this.hand.isComplete && this.hand.get(i)) return { ok: false, error: 'inHand' };
    if (!Number.isSafeInteger(chips) || chips <= 0) return { ok: false, error: 'badAmount' };
    this.seats[i]!.stack += chips;
    return { ok: true };
  }

  eligibleSeats(): number[] {
    const out: number[] = [];
    this.seats.forEach((s, i) => {
      if (s && s.stack > 0 && !s.sittingOut && !s.leaving) out.push(i);
    });
    return out;
  }

  canStart(): boolean {
    return (!this.hand || this.hand.isComplete) && this.eligibleSeats().length >= 2;
  }

  startHand(deck: Card[]): ActResult {
    if (!this.canStart()) return { ok: false, error: 'cannotStart' };
    if (this.pending) {
      this.settings = this.pending;
      this.pending = null;
    }
    const el = this.eligibleSeats();
    const next = el.find((i) => i > this.button) ?? el[0];
    this.button = next;
    this.handIds = new Map(el.map((i) => [i, this.seats[i]!.playerId]));
    this.hand = new Hand({
      players: el.map((i) => ({ seat: i, stack: this.seats[i]!.stack })),
      button: next,
      smallBlind: this.settings.smallBlind,
      bigBlind: this.settings.bigBlind,
      deck,
    });
    this.handNo++;
    if (this.hand.isComplete) return { ok: true };
    return { ok: true };
  }

  act(playerId: string, type: ActionType, amount?: number): ActResult {
    if (!this.hand || this.hand.isComplete) return { ok: false, error: 'noHand' };
    const i = this.seatOf(playerId);
    if (i < 0 || this.handIds.get(i) !== playerId) return { ok: false, error: 'notInHand' };
    return this.hand.act(i, type, amount);
  }

  /** Copy stacks back after the hand and release leaving seats. Returns refunds to credit. */
  finishHand(): Refund[] {
    if (!this.hand || !this.hand.isComplete) return [];
    for (const [seat, pid] of this.handIds) {
      const s = this.seats[seat];
      const hp = this.hand.get(seat)!;
      if (s && s.playerId === pid) s.stack = hp.stack;
    }
    this.handIds = new Map();
    const refunds: Refund[] = [];
    this.seats.forEach((s, i) => {
      if (s && s.leaving) {
        refunds.push({ playerId: s.playerId, chips: s.stack });
        this.seats[i] = null;
      }
    });
    return refunds;
  }

  /** Settings apply now when idle, otherwise at the start of the next hand. */
  changeSettings(next: TableSettings): ActResult {
    for (let i = next.maxSeats; i < 9; i++) if (this.seats[i]) return { ok: false, error: 'seatsInUse' };
    if (this.hand && !this.hand.isComplete) this.pending = next;
    else {
      this.settings = next;
      this.pending = null;
    }
    return { ok: true };
  }
}
