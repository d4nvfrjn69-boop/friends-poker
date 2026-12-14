// Neon win flash: display-only. Which seats and which cards glow when a hand ends, taken from the server's result only.
// - winners = the winners of every pot that was really contested (result.pots[].uncalled is false). A player who only got an
//   uncalled bet back is not a winner. A split pot has several winners, all of them glow.
// - cards = the winners' best-five cards that the server has already shown (seat.bestCards, only sent at a showdown, only for
//   shown hands) and that are really face up on screen (the seat's own visible cards, or the board). Nothing else can glow, so
//   a mucked or unshown card never does. A fold-win has no bestCards at all: only the seat glows.

import { useRef } from 'preact/hooks';

/** True while the pulse may play for the hand that is showing its result: the result arrived as a LIVE change (the previous view
 *  was the same table and hand, still being played, and this view is not the first one after a (re)connect). A result that is
 *  simply there when you connect, reconnect or open the table gets the static ring only. Stays true for that hand, so a re-render
 *  never restarts it; false when there is no result. */
export function usePulse(t: any, fresh: boolean): boolean {
  const prev = useRef<any>(null);
  const hand = useRef<string | null>(null);
  const p = prev.current;
  if (t !== p) {
    if (!t?.result) hand.current = null;
    else if (hand.current === null) {
      const live = !fresh && !!p && p.id === t.id && p.handNo === t.handNo && !!p.hand?.live;
      if (live) hand.current = `${t.id}#${t.handNo}`;
      else hand.current = '';
    }
    prev.current = t;
  }
  return !!t?.result && hand.current === `${t?.id}#${t?.handNo}`;
}

export function winnersOf(t: any): Set<number> {
  const out = new Set<number>();
  const pots = t?.result?.pots;
  if (!Array.isArray(pots)) return out;
  for (const p of pots) {
    if (!p || p.uncalled || !Array.isArray(p.winners)) continue;
    for (const w of p.winners) if (Number.isInteger(w)) out.add(w);
  }
  return out;
}

/** Cards that glow: `board` = winning board cards, `hole` = per winning seat, its winning hole cards. */
export function winCards(t: any): { board: Set<string>; hole: Map<number, Set<string>> } {
  const board = new Set<string>();
  const hole = new Map<number, Set<string>>();
  const winners = winnersOf(t);
  const onBoard: string[] = Array.isArray(t?.hand?.board) ? t.hand.board : [];
  for (const seat of winners) {
    const s = (t.seats ?? []).find((x: any) => x && x.seat === seat);
    if (!s || !Array.isArray(s.bestCards) || !Array.isArray(s.cards)) continue; // not shown: nothing glows
    const mine = new Set<string>();
    for (const c of s.bestCards) {
      if (s.cards.includes(c)) mine.add(c);
      else if (onBoard.includes(c)) board.add(c);
    }
    if (mine.size) hole.set(seat, mine);
  }
  return { board, hole };
}
