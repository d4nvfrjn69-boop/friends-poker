import { describe, it, expect } from 'vitest';
import { Store } from '../../server/db.ts';
import { Wallet, walletId, issuerId, STARTING_CHIPS } from '../../server/wallet.ts';
import { Shop, CHECKOUT_ENABLED, disabledAdapter, PaymentAdapter } from '../../server/shop.ts';
import { hooks, REAL_MONEY, rakeFor, currencyAllowed } from '../../server/realmoney.ts';
import { CATALOG, STARTER_IDS } from '../../shared/catalog.ts';
import { S, CASH_ALLOWED_KEYS } from '../../shared/strings.ts';
import { hasBadWord, maskBadWords } from '../../shared/filter.ts';
import { readFileSync } from 'node:fs';

describe('double-entry wallet', () => {
  it('rejects unbalanced and mixed-currency transactions', () => {
    const store = new Store(':memory:');
    const w = new Wallet(store);
    w.openPlayer('p1');
    expect(() => w.post('x', 'y', 'a', null, [{ account: walletId('p1'), delta: 1 }])).toThrow(/unbalanced/);
    w.ensureAccount(issuerId('grant'), 'system', 'issuer', 'PLAY', true);
    // forge a REAL account by writing raw SQL would be refused by ensureAccount
    expect(() => w.ensureAccount('wallet:REAL:p1', 'p1', 'wallet', 'REAL')).toThrow(/realMoneyOff/);
    expect(currencyAllowed('REAL')).toBe(false);
    expect(currencyAllowed('PLAY')).toBe(true);
  });
  it('play and real can never mix (audit catches mixed entries)', () => {
    const store = new Store(':memory:');
    const w = new Wallet(store);
    w.openPlayer('p1');
    // Bypass the gate with a hand-crafted insert — the audit must still catch it.
    store.run("INSERT INTO accounts (id, owner, kind, currency, allow_negative, balance) VALUES ('wallet:REAL:p1','p1','wallet','REAL',0,0)");
    store.run("INSERT INTO ledger_tx (kind, reason, actor, currency, ref, ts) VALUES ('x','y','z','PLAY',null,1)");
    store.run("INSERT INTO ledger_entries (tx_id, account_id, delta, currency) VALUES (1,'wallet:PLAY:p1',-5,'PLAY')");
    store.run("INSERT INTO ledger_entries (tx_id, account_id, delta, currency) VALUES (1,'wallet:REAL:p1',5,'REAL')");
    const a = w.audit();
    expect(a.ok).toBe(false);
    expect(a.problems.some((p) => p.startsWith('tx:') || p.startsWith('mixed:') || p.startsWith('currency:'))).toBe(true);
  });
  it('refuses to go negative; audit passes after a normal life', () => {
    const store = new Store(':memory:');
    const w = new Wallet(store);
    w.openPlayer('p1');
    w.openPlayer('p2');
    expect(() => w.transfer('x', 'y', 'p1', null, walletId('p1'), walletId('p2'), STARTING_CHIPS + 1)).toThrow(/insufficientChips/);
    expect(w.audit().ok).toBe(true);
  });
});

describe('real-money hooks (all OFF)', () => {
  it('every hook refuses; rake is 0; checkout flag is a literal false', () => {
    expect(REAL_MONEY.enabled).toBe(false);
    expect(REAL_MONEY.rakePercent).toBe(0);
    expect(rakeFor(10000)).toBe(0);
    expect(hooks.kyc.verifyIdentity('x')).toEqual({ ok: false, error: 'realMoneyOff' });
    expect(hooks.location.isAllowedLocation('x', '1.1.1.1')).toEqual({ ok: false, error: 'realMoneyOff' });
    expect(hooks.payments.deposit('x', 100)).toEqual({ ok: false, error: 'realMoneyOff' });
    expect(hooks.payments.withdraw('x', 100)).toEqual({ ok: false, error: 'realMoneyOff' });
    expect(hooks.responsibleGaming.selfExclude('x', 30)).toEqual({ ok: false, error: 'realMoneyOff' });
    expect(CHECKOUT_ENABLED).toBe(false);
  });
});

describe('cosmetics shop (checkout OFF)', () => {
  it('starters are free; buying is impossible while the flag is off, even with a fake adapter', () => {
    const store = new Store(':memory:');
    const paid: string[] = [];
    const fake: PaymentAdapter = {
      name: 'fake',
      createCheckout(playerId, itemId) {
        const sessionId = 'sess_' + itemId;
        paid.push(sessionId);
        return { sessionId, itemId, playerId };
      },
      confirmPaid(id) {
        return paid.includes(id);
      },
    };
    // Even with a working adapter, CHECKOUT_ENABLED=false means Shop refuses.
    const shop = new Shop(store, { enabled: CHECKOUT_ENABLED, adapter: fake });
    shop.grantStarters('p1');
    expect(shop.locker('p1').owned.sort()).toEqual([...STARTER_IDS].sort());
    const paidItem = CATALOG.find((i) => !i.starter)!;
    expect(shop.startCheckout('p1', paidItem.id)).toEqual({ ok: false, error: 'shopClosed' });
    // Even a hand-crafted "complete" refuses.
    expect(shop.completeCheckout({ sessionId: 'x', itemId: paidItem.id, playerId: 'p1' })).toEqual({ ok: false, error: 'shopClosed' });
    // With the flag forced on for a local stub only (test of the adapter path):
    const shopOn = new Shop(store, { enabled: true, adapter: fake });
    const sess = shopOn.startCheckout('p1', paidItem.id);
    expect(sess.ok).toBe(true);
    if (sess.ok) {
      expect(shopOn.completeCheckout(sess.session).ok).toBe(true);
      expect(shopOn.owns('p1', paidItem.id)).toBe(true);
      // purchase never grants chips
      expect(store.get<any>('SELECT COUNT(*) AS n FROM ledger_tx WHERE kind = ?', 'purchase')?.n ?? 0).toBe(0);
    }
  });
  it('disabled adapter itself throws; equip fails for unowned items', () => {
    expect(() => disabledAdapter.createCheckout('p', 'x', 1)).toThrow(/shopClosed/);
    const store = new Store(':memory:');
    const shop = new Shop(store);
    shop.grantStarters('p1');
    expect(shop.equip('p1', 'avatar_dragon')).toEqual({ ok: false, error: 'notOwned' });
    expect(shop.equip('p1', 'avatar_fox').ok).toBe(true);
  });
});

describe('strings and filter (play-money wording)', () => {
  it('notice and no-bots lines match PLAN.md exactly', () => {
    expect(S.notice).toBe("Play money, for entertainment only. Chips have no cash value and can't be bought, cashed out or exchanged. No real-money gambling. 18+.");
    expect(S.noBots).toBe('No bots. Only people you invite.');
  });
  it('no $, cash, buy chips, or win money wording outside the disclaimer', () => {
    const src = readFileSync(new URL('../../shared/strings.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/\$/);
    const flat = (o: any, path = ''): [string, string][] =>
      Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [[path + k, v] as [string, string]] : typeof v === 'function' ? [] : flat(v, path + k + '.')));
    const banned = [/\$/, /\bcash\b/i, /buy chips/i, /win money/i];
    for (const [k, v] of flat(S)) {
      if (CASH_ALLOWED_KEYS.includes(k.split('.').pop()!)) continue;
      for (const re of banned) expect(v, k).not.toMatch(re);
    }
    // shop must never imply chips can be bought
    expect(S.shopNote.toLowerCase()).toContain('chips are never sold');
    expect(S.comingSoon.toLowerCase()).toContain('coming soon');
  });
  it('bad-word filter catches leetspeak and masks chat', () => {
    expect(hasBadWord('f u c k')).toBe(true);
    expect(hasBadWord('sh1t')).toBe(true);
    expect(hasBadWord('hello')).toBe(false);
    expect(maskBadWords('nice shit hand')).toBe('nice **** hand');
  });
});
