// Personal stats (bragging only): hands played, hands won, win rate, best hand, and
// "Sit & Go prize chips" = prize chips credited (PLAY ledger, gross: entries are not subtracted; the label says "prize chips"). Room chips (SESSION) never count
// toward stats or any leaderboard. There is no tipper list or tipper leaderboard anywhere.
import { Store } from './db.ts';
import type { HandRecord } from './history.ts';
import { walletId } from './wallet.ts';

const ORDER = ['highCard', 'pair', 'twoPair', 'trips', 'straight', 'flush', 'fullHouse', 'quads', 'straightFlush', 'royalFlush'];

export interface PersonalStats {
  handsPlayed: number;
  handsWon: number;
  winRate: number; // percent of hands played where you won (part of) a pot
  bestHand: string | null; // category key
  chipsWon: number; // Sit & Go prize chips only; room chips excluded
}

export function personalStats(store: Store, playerId: string): PersonalStats {
  let played = 0;
  let won = 0;
  let best = -1;
  const tables = store.all<{ table_id: string }>('SELECT DISTINCT table_id FROM members WHERE player_id = ?', playerId);
  for (const { table_id } of tables) {
    for (const r of store.hands(table_id) as HandRecord[]) {
      const me = r.players.find((p) => p.id === playerId);
      if (!me) continue;
      played++;
      const mine = r.pots.filter((p) => !p.uncalled && p.winners.includes(me.seat));
      if (mine.length) won++;
      for (const p of mine) if (p.handKey) best = Math.max(best, ORDER.indexOf(p.handKey));
    }
  }
  const prize = store.get<{ s: number }>(
    "SELECT COALESCE(SUM(e.delta),0) AS s FROM ledger_entries e JOIN ledger_tx t ON t.id = e.tx_id WHERE e.account_id = ? AND t.kind = 'sngPrize' AND e.currency = 'PLAY'",
    walletId(playerId),
  );
  return { handsPlayed: played, handsWon: won, winRate: played ? Math.round((1000 * won) / played) / 10 : 0, bestHand: best >= 0 ? ORDER[best] : null, chipsWon: Number(prize?.s ?? 0) };
}
