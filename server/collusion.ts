// Basic fair-play flags for the host to review. These are hints, not verdicts.
export interface HandSummary {
  players: { id: string; ip: string; delta: number }[];
}

export type Flag =
  | { kind: 'sameNetwork'; a: string; b: string }
  | { kind: 'chipFlow'; from: string; to: string; chips: number; hands: number };

/**
 * sameNetwork: two seated players connect from the same IP.
 * chipFlow: net chips moved one way between two players, at least `threshold`, over >= 3 hands.
 * Losses in a hand are attributed to winners in proportion to what each winner gained.
 */
export function fairPlayFlags(hands: HandSummary[], seated: { id: string; ip: string | null }[], threshold: number): Flag[] {
  const flags: Flag[] = [];
  for (let i = 0; i < seated.length; i++)
    for (let j = i + 1; j < seated.length; j++)
      if (seated[i].ip && seated[i].ip === seated[j].ip) flags.push({ kind: 'sameNetwork', a: seated[i].id, b: seated[j].id });
  const flow = new Map<string, { chips: number; hands: number }>();
  for (const h of hands) {
    const winners = h.players.filter((p) => p.delta > 0);
    const gain = winners.reduce((a, p) => a + p.delta, 0);
    if (!gain) continue;
    for (const l of h.players.filter((p) => p.delta < 0))
      for (const w of winners) {
        const k = l.id + '>' + w.id;
        const f = flow.get(k) ?? { chips: 0, hands: 0 };
        f.chips += (-l.delta * w.delta) / gain;
        f.hands++;
        flow.set(k, f);
      }
  }
  for (const [k, f] of flow) {
    const [a, b] = k.split('>');
    const back = flow.get(b + '>' + a) ?? { chips: 0, hands: 0 };
    const net = f.chips - back.chips;
    if (net >= threshold && f.hands >= 3) flags.push({ kind: 'chipFlow', from: a, to: b, chips: Math.round(net), hands: f.hands });
  }
  return flags;
}
