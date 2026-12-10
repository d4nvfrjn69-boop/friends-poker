// Seat and bet pill positions of the table (percent of the stage). Shared by the live bet pills (Table.tsx) and the chip-slide
// ghosts (chipslide.tsx), so a ghost always starts exactly where its bet pill was.

export function seatPos(k: number, n: number, portrait: boolean) {
  const a = Math.PI / 2 + (k * 2 * Math.PI) / n;
  const rx = portrait ? 41 : 43;
  const ry = portrait ? 40 : 41;
  const x = 50 + rx * Math.cos(a);
  // On a phone keep tags fully on screen.
  return { x: portrait ? Math.max(24, Math.min(76, x)) : x, y: 50 + ry * Math.sin(a) };
}

/** Style (percent offsets inside .stage) of the bet pill of the player at ring position k of n. */
export function betStyle(k: number, n: number, portrait: boolean): Record<string, string> {
  const p = seatPos(k, n, portrait);
  let x = 50 + (p.x - 50) * 0.58;
  let y = 50 + (p.y - 50) * 0.5;
  if (portrait) {
    // Phone: bet pills sit beside the pot, in the gap between the opponent's name tag and the pot.
    const side = p.x - 50;
    if (side < -4) {
      x = 2;
      y = 44;
    } else if (side > 4) {
      x = 84;
      y = 44;
    } else if (p.y < 50) {
      // heads-up opponent at the top centre: beside the pot, like the side opponents (not on top of the board)
      x = 84;
      y = 44;
    } else {
      // your own bet: just under the board, above your cards (it used to sit on the empty board slots)
      x = 50;
      y = 66.3;
    }
  } else if (k === 0) {
    // iPad/landscape: your own bet sits in the gap between the board and your hole cards (at 70.5 it sat on top of your cards)
    y = 62;
  }
  // Wide pot pill vs side/top bet pills: bets are anchored by their top-left corner (the deal animation's final `transform: none`
  // replaces the translate in .bet), so a 5-digit bet at x=84% ran off a 390 px screen. Right-hand bets on the phone are anchored
  // by their RIGHT edge instead, so they always end 2% from the screen edge whatever the amount.
  const rightEdge = portrait && x === 84;
  // Landscape: bets of the seats at the top (y < 35%) stay above the pot pill (its top edge is at about 33.5% of the stage,
  // higher while the odds / result lines are showing), whatever the width of the pot.
  if (!portrait && y < 35) y = Math.min(y, 26);
  return rightEdge ? { right: '2%', top: y + '%' } : { left: x + '%', top: y + '%' };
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
