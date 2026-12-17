// The e2e side-pot hook (POST /__test__/stacks) must keep the room-chip ledger equal to the table stack.
// Gate 50096074064 gate (1): the old hook set only the table stack, the next settlement debited more than the
// seat's ledger held, settleHand threw WalletError insufficientChips from a timer, and the server process died.
import { describe, it, expect, afterEach } from 'vitest';
import { DEFAULT_SETTINGS } from '../../server/engine/settings.ts';
import { setup, Client, until, servers } from './sng-helpers.ts';

afterEach(() => servers.splice(0).forEach((s) => s.shutdown()));

function threeSeated() {
  const { gs, store } = setup();
  const host = new Client(gs).signup('Hosty');
  host.send({ t: 'createTable', name: 'Side Pot', settings: { ...DEFAULT_SETTINGS, turnSeconds: 10 } });
  const tableId = host.view.id;
  const invite = host.view.hostPanel.invite;
  const others = ['Ann22', 'Ben22'].map((n, i) => {
    const c = new Client(gs, '10.0.1.' + (i + 2)).signup(n);
    c.send({ t: 'useInvite', token: invite.token });
    host.send({ t: 'approve', playerId: c.id, ok: true });
    c.send({ t: 'openTable', id: tableId });
    return c;
  });
  const all = [host, ...others];
  all.forEach((c, i) => c.send({ t: 'sit', seat: i }));
  return { gs, store, host, all, room: () => gs.rooms.get(tableId)! };
}

const ledgerMatchesTable = (gs: any, room: any) =>
  room.table.seats.filter(Boolean).map((s: any) => [s.stack, gs.wallet.balance(room.seatAcct(s.playerId))]);

describe('e2e stacks hook keeps the ledger in step', () => {
  it('8000/5000/2000: every seat ledger equals its table stack, the audit is clean, and played hands settle', async () => {
    const { gs, host, all, room } = threeSeated();
    expect(gs.setSeatStacksForTest(room(), [8000, 5000, 2000])).toBe(true);
    expect(room().table.seats.slice(0, 3).map((s: any) => s.stack)).toEqual([8000, 5000, 2000]);
    for (const [table, ledger] of ledgerMatchesTable(gs, room())) expect(ledger).toBe(table);
    expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
    host.send({ t: 'run', on: true });
    for (let n = 1; n <= 3; n++) {
      await until(() => host.view?.hand?.live && host.view.hand.no === n);
      while (host.view?.hand?.live && host.view.hand.no === n) {
        const v = host.view;
        const c = all[v.hand.toAct];
        c.send({ t: 'act', action: 'check', hand: v.hand.no }); // refused when facing a bet, then the call goes in
        if (host.view.hand.live && host.view.hand.toAct === v.hand.toAct && host.view.hand.street === v.hand.street) c.send({ t: 'act', action: 'call', hand: v.hand.no });
        await until(() => !host.view.hand.live || host.view.hand.toAct !== v.hand.toAct || host.view.hand.street !== v.hand.street);
      }
      await until(() => !room().table.hand || room().table.hand!.isComplete);
      for (const [table, ledger] of ledgerMatchesTable(gs, room())) expect(ledger).toBe(table);
    }
    expect(gs.wallet.audit()).toEqual({ ok: true, problems: [] });
  }, 30000);

  it('refuses while a hand is live and leaves every stack and ledger alone', async () => {
    const { gs, host, room } = threeSeated();
    host.send({ t: 'run', on: true });
    await until(() => host.view?.hand?.live);
    const before = ledgerMatchesTable(gs, room());
    expect(gs.setSeatStacksForTest(room(), [8000, 5000, 2000])).toBe(false);
    expect(ledgerMatchesTable(gs, room())).toEqual(before);
  });

  it('refuses a stack that is not a positive whole number', () => {
    const { gs, room } = threeSeated();
    for (const bad of [[0, 5000, 2000], [-1, 5000, 2000], [1.5, 5000, 2000], [NaN, 5000, 2000]]) expect(gs.setSeatStacksForTest(room(), bad)).toBe(false);
    for (const [table, ledger] of ledgerMatchesTable(gs, room())) expect(ledger).toBe(table);
  });
});
