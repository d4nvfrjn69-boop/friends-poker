// Prints our odds for Betty's eq.py cases so they can be compared line by line (Paul's cross-check).
import { allInOdds } from '../server/engine/odds.ts';
import { parseCards } from '../server/engine/cards.ts';
const cases: [string[], string][] = [[['As Ah', 'Ks Kh'], ''], [['Ah Kh', '2c 2d'], ''], [['As Ah', 'Ks Kh', 'Qs Qh'], ''], [['Ah Kh', 'Qs Js'], 'Th 7h 2c'], [['8c 8d', 'Ah Ks'], 'Kd 8h 3s'], [['Ac Kc', '7d 7h', 'Qs Js'], 'Tc 9c 2h'], [['Ah Kd', 'Qs Qc'], 'Js Ts 4h 2c']];
for (const [h, b] of cases) {
  const r = allInOdds(h.map((x, seat) => ({ seat, hole: parseCards(x) })), parseCards(b));
  console.log(JSON.stringify(h), JSON.stringify(b), r.method, r.samples ?? '', JSON.stringify(r.players.map((p: any) => [p.win, p.tie, p.equity])));
}
