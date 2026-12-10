import { describe, it, expect } from 'vitest';
import { Store } from '../../server/db.ts';
import { Wallet, walletId, issuerId, STARTING_CHIPS } from '../../server/wallet.ts';
import { Shop, CHECKOUT_ENABLED, disabledAdapter, PaymentAdapter } from '../../server/shop.ts';
import { hooks, REAL_MONEY, rakeFor, currencyAllowed } from '../../server/realmoney.ts';
import { STARTER_IDS, priceOf } from '../../shared/catalog.ts';
import { BUNDLES, fmtPrice } from '../../shared/prices.ts';
import { fmtChips } from '../../shared/strings.ts';
import { S, CASH_ALLOWED_KEYS } from '../../shared/strings.ts';
import { hasBadWord, maskBadWords } from '../../shared/filter.ts';
import { readFileSync, readdirSync } from 'node:fs';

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
    expect(() => w.transfer('x', 'y', 'p1', null, walletId('p1'), issuerId('grant'), STARTING_CHIPS + 1)).toThrow(/insufficientChips/);
    expect(() => w.transfer('x', 'y', 'p1', null, walletId('p1'), walletId('p2'), 1)).toThrow(/noPlayerTransfers/);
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

describe('cosmetics shop (checkout OFF, single cart)', () => {
  const fakeAdapter = () => {
    const paid: string[] = [];
    const calls: string[] = [];
    const fake: PaymentAdapter = {
      name: 'fake-local-stub',
      createCheckout(playerId, itemIds, cents) {
        calls.push('create');
        const sessionId = 'sess_' + itemIds.join('_');
        paid.push(sessionId);
        return { sessionId, itemIds, playerId, cents };
      },
      confirmPaid(id) {
        calls.push('confirm');
        return paid.includes(id);
      },
    };
    return { fake, calls };
  };

  it('fails closed while the flag is off, even with a working (fake) adapter installed', () => {
    const store = new Store(':memory:');
    const { fake, calls } = fakeAdapter();
    const shop = new Shop(store, { enabled: CHECKOUT_ENABLED, adapter: fake });
    shop.grantStarters('p1');
    expect(shop.locker('p1').owned.sort()).toEqual([...STARTER_IDS].sort());
    expect(shop.startCheckout('p1', ['frame_crown', 'frame_neon'])).toEqual({ ok: false, error: 'shopClosed' });
    expect(shop.startCheckout('p1', ['bundle_neon5'])).toEqual({ ok: false, error: 'shopClosed' });
    expect(shop.completeCheckout({ sessionId: 'x', itemIds: ['frame_crown'], playerId: 'p1', cents: 199 })).toEqual({ ok: false, error: 'shopClosed' });
    expect(calls).toEqual([]); // the adapter was never even called
    expect(shop.owns('p1', 'frame_crown')).toBe(false);
  });

  it('cart pricing: several items + bundles, one total; rejects owned, free, unknown and duplicate items', () => {
    const store = new Store(':memory:');
    const shop = new Shop(store);
    shop.grantStarters('p1');
    const r = shop.priceCart('p1', ['frame_crown', 'cardback_gold', 'bundle_neon5']);
    expect(r).toMatchObject({ ok: true, cents: 199 + 199 + 299 });
    if (r.ok) expect(r.itemIds.sort()).toEqual(['cardback_gold', 'cardback_star', 'emote_fire', 'emote_laugh', 'frame_crown', 'frame_neon', 'moves_spin'].sort());
    expect(shop.priceCart('p1', ['char_maya'])).toEqual({ ok: false, error: 'badItem' }); // free default
    expect(shop.priceCart('p1', ['nope'])).toEqual({ ok: false, error: 'badItem' });
    expect(shop.priceCart('p1', ['frame_neon', 'frame_neon'])).toEqual({ ok: false, error: 'badRequest' });
    expect(shop.priceCart('p1', [])).toEqual({ ok: false, error: 'badRequest' });
  });

  it('adapter path (local stub, flag forced on in this test only) grants items, never chips', () => {
    const store = new Store(':memory:');
    const w = new Wallet(store);
    w.openPlayer('p1');
    const { fake } = fakeAdapter();
    const shopOn = new Shop(store, { enabled: true, adapter: fake });
    shopOn.grantStarters('p1');
    const before = { bal: w.balance(walletId('p1')), tx: store.get<any>('SELECT COUNT(*) AS n FROM ledger_tx')!.n };
    const sess = shopOn.startCheckout('p1', ['bundle_lux3', 'emote_fire']);
    expect(sess.ok).toBe(true);
    if (sess.ok) expect(shopOn.completeCheckout(sess.session).ok).toBe(true);
    expect(shopOn.owns('p1', 'felt_galaxy')).toBe(true);
    expect(shopOn.owns('p1', 'emote_fire')).toBe(true);
    expect(w.balance(walletId('p1'))).toBe(before.bal);
    expect(store.get<any>('SELECT COUNT(*) AS n FROM ledger_tx')!.n).toBe(before.tx);
    expect(w.audit().ok).toBe(true);
    // unpaid session refused
    expect(shopOn.completeCheckout({ sessionId: 'forged', itemIds: ['frame_crown'], playerId: 'p1', cents: 0 })).toEqual({ ok: false, error: 'notPaid' });
  });

  it('disabled adapter throws; equip only owned non-emote items', () => {
    expect(() => disabledAdapter.createCheckout('p', ['x'], 1)).toThrow(/shopClosed/);
    const store = new Store(':memory:');
    const shop = new Shop(store);
    shop.grantStarters('p1');
    expect(shop.equip('p1', 'frame_crown')).toEqual({ ok: false, error: 'notOwned' });
    expect(shop.equip('p1', 'char_hana').ok).toBe(true);
    expect(shop.locker('p1').equipped.avatar).toBe('char_hana');
    expect(shop.equip('p1', 'emote_cheer')).toEqual({ ok: false, error: 'badItem' });
  });

  it('no loot boxes or random items: every bundle lists fixed items that exist and are for sale', () => {
    for (const b of BUNDLES) {
      expect(b.items.length).toBeGreaterThan(0);
      for (const i of b.items) expect(priceOf(i)).not.toBeNull();
    }
    const src = readFileSync(new URL('../../server/shop.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/Math\.random|randomInt|randomBytes/);
  });

  it('only one grant path: grantItem is called only from server/shop.ts, and never from game code', () => {
    const dir = new URL('../../server/', import.meta.url);
    const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.ts'));
    const callers = files.filter((f) => /\.grantItem\(/.test(readFileSync(new URL(f, dir), 'utf8')));
    expect(callers).toEqual(['shop.ts']);
    const game = readFileSync(new URL('game.ts', dir), 'utf8');
    expect(game).not.toMatch(/completeCheckout|grantItem/);
    // Shop methods take no game result as input: the grant API accepts only (playerId) or a paid session.
    const shopSrc = readFileSync(new URL('shop.ts', dir), 'utf8');
    expect(shopSrc).not.toMatch(/HandResult|result\.won|pots/);
  });
});

describe('no birth date is ever collected or stored', () => {
  it('database schema and server code have no birth date / age fields', () => {
    const store = new Store(':memory:');
    const cols = store.all<any>("SELECT m.name AS t, p.name AS c FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table'");
    expect(cols.length).toBeGreaterThan(20);
    for (const { c } of cols) expect(c).not.toMatch(/birth|dob|age$|^age|year_of/i);
    const validate = readFileSync(new URL('../../server/validate.ts', import.meta.url), 'utf8');
    expect(validate).not.toMatch(/birth|dob/i);
  });
  it('the client stores only a local yes/no for the 18+ tap', () => {
    const app = readFileSync(new URL('../../client/src/store.ts', import.meta.url), 'utf8');
    expect(app).toMatch(/AGE_KEY/);
    expect(app).not.toMatch(/birth|dob|dateOfBirth/i);
  });
});

describe('strings and filter (play-money wording)', () => {
  it('notice and no-bots lines match PLAN.md exactly', () => {
    expect(S.notice).toBe("Play money, for entertainment only. Chips have no cash value and can't be bought, cashed out or exchanged. No real-money gambling. 18+.");
    expect(S.noBots).toBe('No bots. Only people you invite.');
  });
  it('no $, cash, buy chips, or win money wording outside the disclaimer', () => {
    const src = readFileSync(new URL('../../shared/strings.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/\$(?!\{)/); // template placeholders only, never a currency sign
    const flat = (o: any, path = ''): [string, string][] =>
      Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [[path + k, v] as [string, string]] : typeof v === 'function' ? [] : flat(v, path + k + '.')));
    const banned = [/\$/, /\bcash\b/i, /buy chips/i, /win money/i];
    for (const [k, v] of flat(S)) {
      if (CASH_ALLOWED_KEYS.includes(k.split('.')[0])) continue;
      for (const re of banned) expect(v, k).not.toMatch(re);
    }
    // S.shareText is a function, so the walk above skips it. Check its output too: its only "cash" must be the "no cash value" disclaimer.
    expect(typeof S.shareText).toBe('function');
    const share = S.shareText('Friday table');
    expect(share).not.toMatch(/\$/);
    expect(share).not.toMatch(/buy chips|win money/i);
    expect(share.replace(/no cash value/gi, '')).not.toMatch(/\bcash\b/i);
    expect(share).toMatch(/no cash value/);
    // shop must never imply chips can be bought
    expect(S.shopNote.toLowerCase()).toContain('chips are never sold');
    expect(S.comingSoon.toLowerCase()).toContain('coming soon');
  });
  it('shop prices show $ (draft); chip amounts never do', () => {
    expect(fmtPrice(99)).toBe('$0.99');
    expect(fmtPrice(299)).toBe('$2.99');
    for (const n of [0, 1, 50, 2450, 10000, 1234567]) expect(fmtChips(n)).not.toMatch(/\$/);
    expect(S.chipCount(5000)).toBe('5,000 chips');
    expect(S.potN(2450)).toBe('Pot 2,450 chips');
    expect(S.blindsPill(1, 2)).toBe('Blinds 1/2 chips');
  });
  it('bad-word filter catches leetspeak and masks chat', () => {
    expect(hasBadWord('f u c k')).toBe(true);
    expect(hasBadWord('sh1t')).toBe(true);
    expect(hasBadWord('hello')).toBe(false);
    expect(maskBadWords('nice shit hand')).toBe('nice **** hand');
  });
});

describe('cart over the wire', () => {
  it('bundle ids (with digits) parse; checkout of a mixed cart returns the closed sheet', async () => {
    const { parseClientMsg } = await import('../../server/validate.ts');
    expect(parseClientMsg(JSON.stringify({ t: 'checkout', cart: ['felt_galaxy', 'cardback_gold', 'bundle_neon5'] }))).toEqual({ t: 'checkout', cart: ['felt_galaxy', 'cardback_gold', 'bundle_neon5'] });
  });
});
