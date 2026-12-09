// Builds the per-player table view. This is the ONLY place table state is serialized for
// clients. Hole cards: only the viewer's own, plus other players' cards revealed at showdown.
// The deck and undealt cards are never included.
import { cardToString } from './engine/cards.ts';
import type { Room } from './game.ts';

export interface SeatView {
  seat: number;
  playerId: string;
  name: string;
  stack: number;
  connected: boolean;
  sittingOut: boolean;
  leaving: boolean;
  inHand: boolean;
  folded: boolean;
  allIn: boolean;
  committed: number;
  lastAction: string | null;
  cards: string[] | null;
  hasCards: boolean;
  isTurn: boolean;
  won: number;
  bestKey: string | null;
  bestCards: string[] | null;
}

export function buildView(room: Room, viewerId: string | null, now: number) {
  const t = room.table;
  const h = t.hand;
  const live = !!h && !h.isComplete;
  const res = h?.isComplete ? h.result : null;
  const visible = Math.max(t.settings.maxSeats, ...t.seats.map((s, i) => (s ? i + 1 : 0)));
  const seats: (SeatView | null)[] = [];
  for (let i = 0; i < visible; i++) {
    const s = t.seats[i];
    if (!s) {
      seats.push(null);
      continue;
    }
    const hp = h ? h.get(i) : undefined;
    const sameHandPlayer = !!hp && (h!.isComplete ? room.lastHandIds.get(i) === s.playerId : t.handIds.get(i) === s.playerId);
    const mine = s.playerId === viewerId;
    let cards: string[] | null = null;
    if (sameHandPlayer && hp) {
      if (mine) cards = hp.hole.map(cardToString);
      else if (res && res.shown[i]) cards = res.shown[i].map(cardToString);
    }
    const best = res && sameHandPlayer ? res.best[i] : undefined;
    seats.push({
      seat: i,
      playerId: s.playerId,
      name: s.name,
      stack: live && sameHandPlayer ? hp!.stack : s.stack,
      connected: room.isConnected(s.playerId),
      sittingOut: s.sittingOut,
      leaving: s.leaving,
      inHand: sameHandPlayer && !hp!.folded,
      folded: sameHandPlayer && hp!.folded,
      allIn: sameHandPlayer && hp!.allIn,
      committed: live && sameHandPlayer ? hp!.committed : 0,
      lastAction: sameHandPlayer ? hp!.lastAction : null,
      cards,
      hasCards: sameHandPlayer && !hp!.folded,
      isTurn: live && h!.toAct === i,
      won: res && sameHandPlayer ? res.won[i] ?? 0 : 0,
      bestKey: best ? best.key : null,
      bestCards: best ? best.cards.map(cardToString) : null,
    });
  }
  const meSeat = viewerId ? t.seatOf(viewerId) : -1;
  const legal = live && meSeat >= 0 && t.handIds.get(meSeat) === viewerId ? h!.legal(meSeat) : null;
  const meSeatObj = meSeat >= 0 ? t.seats[meSeat] : null;
  return {
    code: room.code,
    hostId: room.hostId,
    isHost: viewerId === room.hostId,
    settings: t.settings,
    pending: t.pending,
    running: room.running,
    handNo: t.handNo,
    seats,
    button: h ? t.button : -1,
    sb: h ? h.sbSeat : -1,
    bb: h ? h.bbSeat : -1,
    hand: h
      ? {
          no: t.handNo,
          street: h.street,
          live,
          board: h.board.map(cardToString),
          pot: live ? h.players.reduce((a, p) => a + p.total - p.committed, 0) : 0,
          potTotal: h.potTotal,
          currentBet: h.currentBet,
          toAct: live ? h.toAct : null,
          turnMsLeft: live && room.turnDeadline ? Math.max(0, room.turnDeadline - now) : 0,
          turnMs: t.settings.turnSeconds * 1000,
          runout: h.runout,
        }
      : null,
    result: res
      ? {
          byFold: res.byFold,
          pots: res.pots.map((p) => ({ amount: p.amount, winners: p.winners, handKey: p.handKey, uncalled: p.uncalled })),
        }
      : null,
    me: {
      seat: meSeat,
      legal,
      busted: !!meSeatObj && meSeatObj.stack === 0 && !(live && t.handIds.get(meSeat) === viewerId),
      sittingOut: !!meSeatObj?.sittingOut,
    },
    watchers: room.watcherCount(),
  };
}

export type TableView = ReturnType<typeof buildView>;
