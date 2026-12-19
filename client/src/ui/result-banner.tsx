// Hand result banner. Moved unchanged from Table.tsx in the cleanup round.
import { S } from '../../../shared/strings.ts';


/** What one winner of one pot was actually awarded: the server's per-winner share of that pot (result.pots[].shares, engine
 *  PotResult.shares, odd chips included). Only if a view has no shares (older server) is the pot split evenly. */
function awardOf(p: any, w: number): number {
  const s = p.shares?.[w];
  return typeof s === 'number' ? s : Math.floor(p.amount / p.winners.length);
}

export function ResultBanner({ t }: { t: any }) {
  const r = t.result;
  if (!r) return null;
  const name = (seat: number) => t.seats[seat]?.name ?? '?';
  return (
    <div class="result" data-testid="result">
      {r.pots.map((p: any, i: number) =>
        p.uncalled ? (
          <div key={i}>{S.uncalledBack(name(p.winners[0]), p.amount)}</div>
        ) : (
          <div key={i}>
            {r.pots.filter((x: any) => !x.uncalled).length > 1 ? S.sidePot(i) + ': ' : ''}
            {p.winners.length > 1 ? S.splitPot + ' · ' : ''}
            {p.winners.map((w: number) => S.wins(name(w), awardOf(p, w), p.handKey ? S.hands[p.handKey] : null)).join(' · ')}
          </div>
        ),
      )}
    </div>
  );
}
