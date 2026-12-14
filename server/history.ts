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
  fairness: { commit: string; serverSeed: string; clientSeeds: { seat: number; seed: string }[] };
}

/** Cards a given viewer may see for a finished hand. */
export function visibleHoles(r: HandRecord, viewerId: string | null): Record<number, string[]> {
  const out: Record<number, string[]> = {};
  for (const p of r.players) if (p.id === viewerId || r.shown.includes(p.seat)) out[p.seat] = r.holes[p.seat];
  return out;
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
    lines.push(`Revealed seed: ${r.fairness.serverSeed}`);
    lines.push(`Device seeds: ${r.fairness.clientSeeds.map((c) => `seat ${c.seat + 1}=${c.seed}`).join(', ') || 'none'}`);
    lines.push('');
  }
  return lines.join('\n');
}
