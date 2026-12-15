import { cardName } from '../shared/fairness.ts';
// Hand history records and the downloadable text log. The stored record keeps every hole
// card (server only). The text a player downloads includes only their own hole cards and
// cards shown at showdown, plus the shuffle commit, revealed seed and device seeds.
import { S, fmtChips } from '../shared/strings.ts';

export interface HandRecord {
  table: string;
  tableName: string;
  handNo: number;
  startedAt: number;
  endedAt: number;
  smallBlind: number;
  bigBlind: number;
  button: number;
  players: { seat: number; id: string; name: string; ip: string; start: number; end: number }[];
  dealOrder: number[];
  holes: Record<number, string[]>; // ALL hole cards: never send this object as-is
  shown: number[]; // seats whose cards were shown
  board: string[];
  actions: { street: string; seat: number; type: string; amount: number; to: number; allIn: boolean; timeout?: boolean }[];
  pots: { amount: number; winners: number[]; handKey: string | null; uncalled: boolean }[];
  fairness: { commit: string; serverSeed: string; clientSeeds: { seat: number; seed: string }[]; deck?: number[]; salts?: string[]; positionCommits?: string[] };
}

/** Cards a given viewer may see for a finished hand. */
export function visibleHoles(r: HandRecord, viewerId: string | null): Record<number, string[]> {
  const out: Record<number, string[]> = {};
  for (const p of r.players) if (p.id === viewerId || r.shown.includes(p.seat)) out[p.seat] = r.holes[p.seat];
  return out;
}

const BOARD_OFFSETS = [1, 2, 3, 5, 7];
/** Deck positions of the cards this viewer may see: own + shown hole cards, and the board cards that were dealt. */
export function shownOpenings(r: HandRecord, viewerId: string | null): { pos: number; card: string; salt: string; commit: string }[] {
  const f = r.fairness;
  if (!f.deck || !f.salts || !f.positionCommits) return [];
  const n = r.dealOrder.length;
  const pos: number[] = [];
  r.dealOrder.forEach((seat, i) => {
    const p = r.players.find((x) => x.seat === seat);
    if (p && (p.id === viewerId || r.shown.includes(seat))) pos.push(i, i + n);
  });
  r.board.forEach((_, i) => pos.push(2 * n + BOARD_OFFSETS[i]));
  return pos.sort((a, b) => a - b).map((i) => ({ pos: i, card: cardName(f.deck![i]), salt: f.salts![i], commit: f.positionCommits![i] }));
}

export function historyText(records: HandRecord[], viewerId: string | null): string {
  const lines: string[] = [];
  lines.push(`${S.appName} — ${S.history}`);
  lines.push(S.notice);
  lines.push('');
  for (const r of records) {
    const name = (seat: number) => r.players.find((p) => p.seat === seat)?.name ?? '?';
    lines.push(`=== #${r.handNo} · ${r.tableName} · ${new Date(r.endedAt).toISOString()} · ${S.smallBlind} ${fmtChips(r.smallBlind)} / ${S.bigBlind} ${fmtChips(r.bigBlind)}`);
    lines.push(`Button: seat ${r.button + 1} (${name(r.button)})`);
    for (const p of r.players) lines.push(`Seat ${p.seat + 1}: ${p.name} (${fmtChips(p.start)} ${S.chips})`);
    const holes = visibleHoles(r, viewerId);
    for (const [seat, cards] of Object.entries(holes)) lines.push(`Cards ${name(Number(seat))}: ${cards.join(' ')}`);
    let street = '';
    let boardIdx = 0;
    for (const a of r.actions) {
      if (a.street !== street) {
        street = a.street;
        const add = street === 'flop' ? 3 : street === 'turn' || street === 'river' ? 1 : 0;
        boardIdx += add;
        lines.push(`-- ${S.streets[street] ?? street}${boardIdx ? ' [' + r.board.slice(0, boardIdx).join(' ') + ']' : ''}`);
      }
      const label = S.lastActions[a.type] ?? a.type;
      lines.push(`${name(a.seat)}: ${label}${a.amount ? ' ' + fmtChips(a.amount) : ''}${a.allIn ? ' (' + S.allIn + ')' : ''}${a.timeout ? ' (timer)' : ''}`);
    }
    if (r.board.length) lines.push(`Board: ${r.board.join(' ')}`);
    r.pots.forEach((p, i) => {
      if (p.uncalled) lines.push(S.uncalledBack(name(p.winners[0]), p.amount));
      else lines.push(`${S.sidePot(i)} ${fmtChips(p.amount)}: ${p.winners.map(name).join(', ')}${p.handKey ? ' — ' + (S.hands[p.handKey] ?? p.handKey) : ''}`);
    });
    for (const p of r.players) lines.push(`${p.name}: ${p.end - p.start >= 0 ? '+' : ''}${fmtChips(p.end - p.start)}`);
    lines.push(`Shuffle commit (SHA-256 of seed): ${r.fairness.commit}`);
    // The seed is never revealed: it would rebuild the whole deck, including folded cards and undealt board cards.
    lines.push(`Card commitments: ${r.fairness.positionCommits ? 'one per deck position, published before the hand' : 'not recorded for this hand'}`);
    for (const o of shownOpenings(r, viewerId)) lines.push(`Card proof: position ${o.pos + 1} = ${o.card}, salt ${o.salt}, commitment ${o.commit}`);
    lines.push('');
  }
  return lines.join('\n');
}
