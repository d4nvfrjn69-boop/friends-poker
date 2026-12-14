// Personal stats (bragging only): hands played, hands won, win rate, best hand, and
// No chip totals at all: table chips (SESSION: cash-table stacks and Sit & Go stacks) never count toward stats or any leaderboard, and
// nothing here reads the ledger. There is no tipper list or tipper leaderboard anywhere.
import { Store } from './db.ts';
import type { HandRecord } from './history.ts';

const ORDER = ['highCard', 'pair', 'twoPair', 'trips', 'straight', 'flush', 'fullHouse', 'quads', 'straightFlush', 'royalFlush'];

export interface PersonalStats {
  handsPlayed: number;
  handsWon: number;
  winRate: number; // percent of hands played where you won (part of) a pot
  bestHand: string | null; // category key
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
  return { handsPlayed: played, handsWon: won, winRate: played ? Math.round((1000 * won) / played) / 10 : 0, bestHand: best >= 0 ? ORDER[best] : null };
}
