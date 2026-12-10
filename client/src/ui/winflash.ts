// Neon win flash: display-only. Which seats and which cards glow when a hand ends, taken from the server's result only.
// - winners = the winners of every pot that was really contested (result.pots[].uncalled is false). A player who only got an
//   uncalled bet back is not a winner. A split pot has several winners, all of them glow.
// - cards = the winners' best-five cards that the server has already shown (seat.bestCards, only sent at a showdown, only for
//   shown hands) and that are really face up on screen (the seat's own visible cards, or the board). Nothing else can glow, so
//   a mucked or unshown card never does. A fold-win has no bestCards at all: only the seat glows.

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
