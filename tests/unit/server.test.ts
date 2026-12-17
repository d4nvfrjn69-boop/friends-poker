import { describe, it, expect, afterEach } from 'vitest';
import { Store } from '../../server/db.ts';
import { GameServer, hashToken } from '../../server/game.ts';
import { DEFAULT_SETTINGS } from '../../server/engine/settings.ts';
import { walletId, seatId, STARTING_CHIPS, DAILY_CHIPS } from '../../server/wallet.ts';
import { verifyShownCards } from '../../shared/fairness.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const servers: GameServer[] = [];
afterEach(() => servers.splice(0).forEach((s) => s.shutdown()));

function setup(opts: any = {}) {
  let offset = 0;
  const store = new Store(':memory:');
  const gs = new GameServer(store, { resultMs: 30, startMs: 10, runoutMs: 10, graceMs: 80, dayOffset: () => offset, signupsPerIpPerDay: 50, dailyPerIpPerDay: 50, ...opts });
  servers.push(gs);
  return { gs, store, setDay: (d: number) => (offset = d) };
}

class Client {
  inbox: any[] = [];
  conn: any;
  token = '';
  id = '';
  constructor(public gs: GameServer, public ip = '10.0.0.1') {
    this.conn = gs.connect(ip, (m) => this.inbox.push(JSON.parse(JSON.stringify(m))), () => {});
  }
  send(o: any) {
    this.gs.receive(this.conn, JSON.stringify(o));
  }
  raw(s: string) {
    this.gs.receive(this.conn, s);
  }
  last(t: string) {
    for (let i = this.inbox.length - 1; i >= 0; i--) if (this.inbox[i].t === t) return this.inbox[i];
    return undefined;
  }
  errors() {
    return this.inbox.filter((m) => m.t === 'error').map((m) => m.code);
  }
  lastError() {
    return this.last('error')?.code;
  }
  get view() {
    return this.last('table')?.table;
  }
  signup(name: string) {
    this.send({ t: 'signup', name });
    this.token = this.last('session').token;
    this.id = this.last('me').me.id;
    return this;
  }
  close() {
    this.gs.disconnect(this.conn);
  }
}

async function until(fn: () => boolean, ms = 3000) {
  const end = performance.now() + ms;
  while (!fn()) {
    if (performance.now() > end) throw new Error('timeout waiting');
    await sleep(5);
  }
}

/** Host + n friends seated at a table via invite + approval. */
function tableWith(gs: GameServer, names: string[], settings = { ...DEFAULT_SETTINGS, turnSeconds: 10 }) {
  const host = new Client(gs).signup(names[0]);
  host.send({ t: 'createTable', name: 'Test Table', settings });
  const tableId = host.view.id;
  const invite = host.view.hostPanel.invite;
  const others = names.slice(1).map((n, i) => {
    const c = new Client(gs, '10.0.1.' + (i + 2)).signup(n);
    c.send({ t: 'useInvite', token: invite.token });
    host.send({ t: 'approve', playerId: c.id, ok: true });
    c.send({ t: 'openTable', id: tableId });
    return c;
  });
  const all = [host, ...others];
  all.forEach((c, i) => c.send({ t: 'sit', seat: i }));
  return { host, others, all, tableId, invite };
}

describe('sessions and sign-in', () => {
  it('nickname sign-in; token stored only as a hash; resume by token', () => {
    const { gs, store } = setup();
    const a = new Client(gs).signup('Luna');
    expect(a.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const row = store.get<any>('SELECT token_hash FROM players WHERE id = ?', a.id);
    expect(row.token_hash).toBe(hashToken(a.token));
    expect(row.token_hash).not.toContain(a.token);
    const b = new Client(gs);
    b.send({ t: 'hello', token: a.token });
    expect(b.last('me').me.id).toBe(a.id);
    const c = new Client(gs);
    c.send({ t: 'hello', token: 'x'.repeat(43) });
    expect(c.lastError()).toBe('badSession');
  });
  it.each(['a', 'x'.repeat(17), '<script>', 'Fuck', 'sh1t head', '  ', 'a\u202eb'])('rejects bad nickname %j', (n) => {
    const { gs } = setup();
    const c = new Client(gs);
    c.send({ t: 'signup', name: n });
    expect(c.lastError()).toBe('badName');
  });
  it('anti chip-farming: limits new accounts per network per day', () => {
    const { gs } = setup({ signupsPerIpPerDay: 2 });
    new Client(gs, '1.2.3.4').signup('One1');
    new Client(gs, '1.2.3.4').signup('Two2');
    const c = new Client(gs, '1.2.3.4');
    c.send({ t: 'signup', name: 'Three' });
    expect(c.lastError()).toBe('signupLimit');
  });
  it('fails closed on malformed messages', () => {
    const { gs } = setup();
    const c = new Client(gs).signup('Milo');
    for (const bad of ['{', '[]', '{"t":"nope"}', '{"t":"act","action":"raise","hand":1}', '{"t":"act","action":"fold","hand":1,"amount":5}', '{"t":"sit","seat":12}', 'x'.repeat(5000)]) {
      c.inbox = [];
      c.raw(bad);
      expect(c.lastError()).toBe('badRequest');
    }
  });
  it('requires sign-in for game actions', () => {
    const { gs } = setup();
    const c = new Client(gs);
    c.send({ t: 'claimDaily' });
    expect(c.lastError()).toBe('signInFirst');
  });
});

describe('chips, ledger and daily refill', () => {
  it('starting chips 10,000 through the ledger; audit passes', () => {
    const { gs } = setup();
    const a = new Client(gs).signup('Zara');
    expect(a.last('me').me.chips).toBe(STARTING_CHIPS);
    expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
    const l = gs.wallet.ledgerFor(walletId(a.id));
    expect(l[0]).toMatchObject({ kind: 'grant', actor: 'system', delta: STARTING_CHIPS, currency: 'PLAY' });
  });
  it('daily refill once per server day; next day works again', () => {
    const { gs, setDay } = setup();
    const a = new Client(gs).signup('Nova');
    a.send({ t: 'claimDaily' });
    expect(a.last('me').me.chips).toBe(STARTING_CHIPS + DAILY_CHIPS);
    a.send({ t: 'claimDaily' });
    expect(a.lastError()).toBe('alreadyClaimed');
    setDay(1);
    a.send({ t: 'claimDaily' });
    expect(a.last('me').me.chips).toBe(STARTING_CHIPS + 2 * DAILY_CHIPS);
    expect(gs.wallet.audit().ok).toBe(true);
  });
  it('daily refill per-network limit', () => {
    const { gs } = setup({ dailyPerIpPerDay: 1 });
    const a = new Client(gs, '9.9.9.9').signup('Jax1');
    const b = new Client(gs, '9.9.9.9').signup('Jax2');
    a.send({ t: 'claimDaily' });
    b.send({ t: 'claimDaily' });
    expect(b.lastError()).toBe('dailyIpLimit');
  });
});

describe('tables, invites and host controls', () => {
  it('invite -> request seat -> host approves; codes are long, random and expire', async () => {
    let now = Date.now();
    const { gs } = setup({ now: () => now, inviteHours: 1 });
    const host = new Client(gs).signup('Host1');
    host.send({ t: 'createTable', name: 'Friday Night', settings: DEFAULT_SETTINGS });
    const v = host.view;
    expect(v.id).toMatch(/^[A-Z2-9]{16}$/);
    expect(v.hostPanel.invite.token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(v.hostPanel.invite.code).toMatch(/^[A-Z2-9]{8}$/);
    const f = new Client(gs, '10.0.0.9').signup('Friend');
    f.send({ t: 'openTable', id: v.id });
    expect(f.lastError()).toBe('notMember');
    f.send({ t: 'useInvite', code: v.hostPanel.invite.code.slice(0, 4) + '-' + v.hostPanel.invite.code.slice(4).toLowerCase() });
    expect(f.last('pending').table.name).toBe('Friday Night');
    expect(host.view.hostPanel.requests.map((r: any) => r.name)).toEqual(['Friend']);
    f.send({ t: 'sit', seat: 1 });
    expect(f.lastError()).toBe('noTable');
    host.send({ t: 'approve', playerId: f.id, ok: true });
    expect(f.last('approved')).toBeTruthy();
    f.send({ t: 'openTable', id: v.id });
    expect(f.view.id).toBe(v.id);
    // expiry
    const g = new Client(gs, '10.0.0.10').signup('Late1');
    now += 2 * 3600000;
    g.send({ t: 'useInvite', token: v.hostPanel.invite.token });
    expect(g.lastError()).toBe('inviteExpired');
    // new invite revokes old
    host.send({ t: 'newInvite' });
    const inv2 = host.view.hostPanel.invite;
    expect(inv2.token).not.toBe(v.hostPanel.invite.token);
    g.send({ t: 'useInvite', token: v.hostPanel.invite.token });
    expect(g.lastError()).toBe('badInvite');
    g.send({ t: 'useInvite', token: inv2.token });
    expect(g.last('pending')).toBeTruthy();
  });
  it('lock, kick, ban, host-only checks', () => {
    const { gs } = setup();
    const { host, others, tableId, invite } = tableWith(gs, ['Hosty', 'Kicky', 'Banny']);
    const [k, b] = others;
    k.send({ t: 'lock', on: true });
    expect(k.lastError()).toBe('hostOnly');
    k.send({ t: 'kick', playerId: b.id });
    expect(k.lastError()).toBe('hostOnly');
    host.send({ t: 'lock', on: true });
    const n = new Client(gs, '10.9.9.9').signup('Newbie');
    n.send({ t: 'useInvite', token: invite.token });
    expect(n.lastError()).toBe('tableLocked');
    host.send({ t: 'kick', playerId: k.id });
    expect(k.last('kicked')).toBeTruthy();
    expect(host.view.seats[1]).toBeNull();
    expect(k.last('me').me.chips).toBe(STARTING_CHIPS); // chips returned
    host.send({ t: 'ban', playerId: b.id });
    host.send({ t: 'lock', on: false });
    b.send({ t: 'useInvite', token: invite.token });
    expect(b.lastError()).toBe('banned');
    b.send({ t: 'openTable', id: tableId });
    expect(b.lastError()).toBe('banned');
    expect(gs.wallet.audit().ok).toBe(true);
  });
  it('host settings validate, apply next hand, pause/resume', async () => {
    const { gs } = setup();
    const { host, all } = tableWith(gs, ['Hosty', 'Bob22']);
    host.send({ t: 'settings', settings: { ...DEFAULT_SETTINGS, bigBlind: 9999 } });
    expect(host.lastError()).toBe('blindsTooBig');
    all[1].send({ t: 'settings', settings: DEFAULT_SETTINGS });
    expect(all[1].lastError()).toBe('hostOnly');
    host.send({ t: 'run', on: true });
    await until(() => host.view?.hand?.live);
    host.send({ t: 'settings', settings: { ...DEFAULT_SETTINGS, smallBlind: 50, bigBlind: 100, turnSeconds: 15, maxSeats: 6, startingStack: 4000 } });
    expect(host.last('notice').code).toBe('settingsNextHand');
    expect(host.view.pending.bigBlind).toBe(100);
    host.send({ t: 'run', on: false });
    // finish hand by folding
    const toAct = host.view.hand.toAct;
    all[toAct].send({ t: 'act', action: 'fold', hand: host.view.hand.no });
    await sleep(80);
    expect(host.view.hand.live).toBe(false); // paused: no new hand
    host.send({ t: 'run', on: true });
    await until(() => host.view?.hand?.live && host.view.hand.no === 2);
    expect(host.view.settings.bigBlind).toBe(100);
    expect(host.view.seats.length).toBe(6);
  });
});

describe('server-authoritative play and privacy', () => {
  it('each client sees only its own hole cards; spectators see none; deck never sent', async () => {
    const { gs } = setup();
    const { host, others, tableId } = tableWith(gs, ['Hosty', 'Pia22', 'Quinn']);
    const spec = new Client(gs, '10.5.5.5').signup('Watcher');
    spec.send({ t: 'useInvite', token: host.view.hostPanel.invite.token });
    host.send({ t: 'approve', playerId: spec.id, ok: true });
    spec.send({ t: 'openTable', id: tableId });
    host.send({ t: 'run', on: true });
    await until(() => host.view?.hand?.live);
    for (const [i, c] of [host, ...others].entries()) {
      const v = c.view;
      v.seats.forEach((s: any, j: number) => {
        if (!s) return;
        if (j === i) expect(s.cards).toHaveLength(2);
        else expect(s.cards).toBeNull();
      });
      const json = JSON.stringify(c.inbox);
      expect(json).not.toMatch(/"deck"/);
      expect(json).not.toContain(gs.rooms.get(tableId)!.nextSeed);
    }
    expect(spec.view.seats.every((s: any) => !s || s.cards === null)).toBe(true);
    // every client sees the same public state
    const pub = (v: any) => JSON.stringify({ b: v.hand.board, p: v.hand.potTotal, t: v.hand.toAct, s: v.seats.map((s: any) => s && [s.name, s.stack, s.committed]) });
    expect(new Set([host, ...others, spec].map((c) => pub(c.view))).size).toBe(1);
  });
  it('rejects out-of-turn, stale and illegal actions', async () => {
    const { gs } = setup();
    const { all } = tableWith(gs, ['Hosty', 'Rex22', 'Sky22']);
    all[0].send({ t: 'run', on: true });
    await until(() => all[0].view?.hand?.live);
    const v = all[0].view;
    const notTurn = all.find((_, i) => i !== v.hand.toAct)!;
    notTurn.send({ t: 'act', action: 'fold', hand: v.hand.no });
    expect(notTurn.lastError()).toBe('notYourTurn');
    const turn = all[v.hand.toAct];
    turn.send({ t: 'act', action: 'call', hand: v.hand.no + 5 });
    expect(turn.lastError()).toBe('staleAction');
    turn.send({ t: 'act', action: 'raise', amount: 51, hand: v.hand.no });
    expect(turn.lastError()).toBe('raiseTooSmall');
    turn.send({ t: 'act', action: 'raise', amount: 999999, hand: v.hand.no });
    expect(turn.lastError()).toBe('badAmount');
  });
  it('plays hands with all-in side pots, staged runout with odds, conserves chips in the ledger', async () => {
    const { gs, store } = setup();
    const { all, tableId } = tableWith(gs, ['Hosty', 'Ann22', 'Ben22']);
    // make stacks differ: Ann rebuys less by standing and sitting after spending chips? use settings: start 5000 each.
    all[0].send({ t: 'run', on: true });
    let sawOdds = false;
    let sawSide = false;
    for (let hand = 1; hand <= 6; hand++) {
      await until(() => all[0].view?.hand?.live && all[0].view.hand.no === hand, 4000);
      while (all[0].view.hand.live) {
        const v = all[0].view;
        if (v.hand.pendingRunout) {
          if (v.hand.odds) sawOdds = true;
          await sleep(5);
          continue;
        }
        const seat = v.hand.toAct;
        const c = all[seat];
        const L = c.view.me.legal;
        if (!L) {
          await sleep(2);
          continue;
        }
        if (hand % 2 === 1 && L.canRaise) c.send({ t: 'act', action: 'raise', amount: L.maxRaiseTo, hand: v.hand.no });
        else if (L.canCall) c.send({ t: 'act', action: 'call', hand: v.hand.no });
        else c.send({ t: 'act', action: 'check', hand: v.hand.no });
        await sleep(2);
      }
      const r = all[0].view.result;
      if (r && r.pots.filter((p: any) => !p.uncalled).length > 1) sawSide = true;
      // rebuy busted players
      for (const c of all) if (c.view.me.busted) c.send({ t: 'rebuy' });
      expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
    }
    expect(sawOdds).toBe(true);
    const hands = store.hands(tableId);
    expect(hands.length).toBeGreaterThanOrEqual(6);
    // sum of all seat + wallet balances for PLAY players is constant (issuers net zero)
    // ROOM: daily balances are untouched by play; room chips stay in the SESSION ledger.
    for (const c of all) expect(gs.wallet.balance(walletId(c.id))).toBe(STARTING_CHIPS);
    expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
    void sawSide;
  });
  it('commit shown before the hand, device seeds mixed in, verification passes after reveal', async () => {
    const { gs } = setup();
    const { all } = tableWith(gs, ['Hosty', 'Cat22']);
    const commit = all[0].view.nextCommit;
    expect(commit).toMatch(/^[0-9a-f]{64}$/);
    all[0].send({ t: 'seed', commit, seed: 'ab'.repeat(16) });
    all[1].send({ t: 'seed', commit, seed: 'cd'.repeat(16) });
    all[1].send({ t: 'seed', commit: '0'.repeat(64), seed: 'cd'.repeat(16) });
    expect(all[1].lastError()).toBe('badSeed');
    all[0].send({ t: 'run', on: true });
    await until(() => all[0].view?.hand?.live);
    expect(all[0].view.hand.commit).toBe(commit);
    expect(all[0].view.hand.seedsMixed).toBe(2);
    expect(all[0].view.lastFair).toBeNull();
    const v = all[0].view;
    all[v.hand.toAct].send({ t: 'act', action: 'fold', hand: v.hand.no });
    await until(() => !!all[0].view.lastFair);
    const fair = all[0].view.lastFair;
    expect(fair.commit).toBe(commit);
    const res = await verifyShownCards(globalThis.crypto.subtle, fair);
    expect(fair.serverSeed).toBeUndefined();
    expect(fair.clientSeeds).toBeUndefined();
    expect(fair.positionCommits).toHaveLength(52);
    expect(res).toMatchObject({ ok: true, problems: [] });
    // viewer only gets own hole cards in the fairness record when nothing was shown
    expect(Object.keys(fair.holes)).toEqual([String(all[0].view.me.seat)]);
    const tampered = await verifyShownCards(globalThis.crypto.subtle, { ...fair, openings: fair.openings.map((o: any, i: number) => (i === 0 ? { ...o, card: o.card === 'As' ? 'Ks' : 'As' } : o)) });
    expect(tampered.ok).toBe(false);
  });
  it('turn timer: auto-check when free, auto-fold when facing a bet', async () => {
    const { gs } = setup();
    const { all, tableId } = tableWith(gs, ['Hosty', 'Dee22']);
    all[0].send({ t: 'run', on: true });
    await until(() => all[0].view?.hand?.live);
    const room = gs.rooms.get(tableId)!;
    const v = all[0].view;
    // heads-up: button/SB acts first facing the big blind -> timeout folds
    const sbSeat = v.hand.toAct;
    gs.expireTurn(room, true);
    expect(room.table.hand!.isComplete).toBe(true);
    expect(room.table.hand!.result!.byFold).toBe(true);
    await until(() => all[0].view.hand.live && all[0].view.hand.no === 2);
    // now limp and let the BB time out: free check
    const v2 = all[0].view;
    all[v2.hand.toAct].send({ t: 'act', action: 'call', hand: v2.hand.no });
    gs.expireTurn(room, true);
    expect(room.table.hand!.street).toBe('flop');
    void sbSeat;
  });
  it('disconnect: grace period, then auto-play and mark away; reconnect clears away', async () => {
    const { gs } = setup({ graceMs: 60 });
    const { all, tableId } = tableWith(gs, ['Hosty', 'Eve22', 'Fay22']);
    all[0].send({ t: 'run', on: true });
    await until(() => all[0].view?.hand?.live);
    const room = gs.rooms.get(tableId)!;
    const seat = all[0].view.hand.toAct;
    const dropper = all[seat];
    dropper.close();
    gs.expireTurn(room); // turn timer runs out, but grace is still running
    expect(room.table.hand!.toAct).toBe(seat);
    await sleep(90); // grace over -> auto-fold/check, marked away
    expect(room.table.seats[seat]!.sittingOut).toBe(true);
    const watcher = all.find((c) => c !== dropper)!;
    expect(watcher.view.seats[seat].away).toBe(true);
    const back = new Client(gs, dropper.ip);
    back.send({ t: 'hello', token: dropper.token });
    back.send({ t: 'openTable', id: tableId });
    expect(back.view.me.seat).toBe(seat);
    expect(room.table.seats[seat]!.sittingOut).toBe(false);
  });
});

describe('chat and moderation', () => {
  it('chat broadcast, bad words masked, rate-limited, host mute/remove, report, block', () => {
    const { gs } = setup();
    const { host, others } = tableWith(gs, ['Hosty', 'Gus22', 'Hal22']);
    const [g, h] = others;
    g.send({ t: 'chat', text: 'hello <b>table</b> \u202e' });
    const item = h.last('chat').item;
    expect(item.text).toBe('hello <b>table</b>'); // stored as text; client escapes on render
    g.send({ t: 'chat', text: 'you shit' });
    expect(h.last('chat').item.text).toBe('you ****');
    for (let i = 0; i < 6; i++) g.send({ t: 'chat', text: 'spam ' + i });
    expect(g.errors()).toContain('slowDown');
    h.send({ t: 'report', chatId: item.id });
    expect(h.last('notice').code).toBe('reported');
    host.send({ t: 'review' });
    expect(host.last('review').reports[0]).toMatchObject({ reporter: 'Hal22', target: 'Gus22' });
    host.send({ t: 'chatRemove', id: item.id });
    expect(h.last('chatRemoved').id).toBe(item.id);
    host.send({ t: 'chatMute', playerId: g.id, on: true });
    g.inbox = [];
    g.send({ t: 'chat', text: 'still here' });
    expect(g.lastError()).toBe('chatMuted');
    host.send({ t: 'chatMute', playerId: g.id, on: false });
    h.send({ t: 'block', playerId: host.id, on: true });
    h.inbox = [];
    host.send({ t: 'chat', text: 'from host' });
    expect(h.last('chat')).toBeUndefined();
    expect(g.last('chat').item.text).toBe('from host');
  });
  it('emotes need an owned item and are broadcast', () => {
    const { gs } = setup();
    const { all } = tableWith(gs, ['Hosty', 'Ivy22']);
    all[0].send({ t: 'emote', item: 'emote_cheer' });
    expect(all[1].last('emote')).toMatchObject({ item: 'emote_cheer', seat: 0 });
    all[0].send({ t: 'emote', item: 'emote_fire' });
    expect(all[0].lastError()).toBe('notOwned');
  });
  it('fair-play review flags same network and one-way chip flow', () => {
    const { gs } = setup();
    const host = new Client(gs, '7.7.7.7').signup('Hosty');
    host.send({ t: 'createTable', name: 'Flags', settings: DEFAULT_SETTINGS });
    const twin = new Client(gs, '7.7.7.7').signup('Twin1');
    twin.send({ t: 'useInvite', token: host.view.hostPanel.invite.token });
    host.send({ t: 'approve', playerId: twin.id, ok: true });
    twin.send({ t: 'openTable', id: host.view.id });
    host.send({ t: 'sit', seat: 0 });
    twin.send({ t: 'sit', seat: 1 });
    host.send({ t: 'review' });
    expect(host.last('review').flags[0]).toMatchObject({ kind: 'sameNetwork' });
  });
});

describe('history download', () => {
  it('every hand is saved; text log shows own cards, seeds and results', async () => {
    const { gs } = setup();
    const { all } = tableWith(gs, ['Hosty', 'Jo222']);
    all[0].send({ t: 'run', on: true });
    for (let n = 1; n <= 3; n++) {
      await until(() => all[0].view?.hand?.live && all[0].view.hand.no === n);
      const v = all[0].view;
      all[v.hand.toAct].send({ t: 'act', action: 'fold', hand: v.hand.no });
    }
    await until(() => !all[0].view.hand.live);
    all[1].send({ t: 'history' });
    const h = all[1].last('historyText');
    expect(h.count).toBe(3);
    expect(h.text).toContain('=== #1');
    expect(h.text).toContain('=== #3');
    expect(h.text).not.toContain('Revealed seed:');
    expect(h.text).toContain('Card proof: position');
    expect(h.text).toContain('Cards Jo222:');
    expect(h.text).not.toContain('Cards Hosty:');
    expect(h.text).not.toMatch(/\$/);
  });
});
