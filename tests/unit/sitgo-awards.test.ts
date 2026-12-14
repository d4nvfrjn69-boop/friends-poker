// Sit & Go awards (Woody via Gork: "Trophy, badge or something"): 1st-place trophy, 2nd/3rd badges, shown on the profile and on the
// places-only result screen. Cosmetic only: no chips, no value, no ledger effect. Persisted per player; survive a restart.
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Store } from '../../server/db.ts';
import { walletId, STARTING_CHIPS } from '../../server/wallet.ts';
import { awardFor, AWARD_ART, SNG_AWARDS } from '../../shared/sitgo.ts';
import { S } from '../../shared/strings.ts';
import { servers, setup, Client, until, bal, sngLobby, seatAll, playToFinish } from './sng-helpers.ts';

afterEach(() => servers.splice(0).forEach((s) => s.shutdown()));
const ROOT = join(import.meta.dirname, '../..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

/** The whole chip ledger, every currency: transactions, entries and account balances. */
const ledgerSnap = (store: Store) => ({
  txs: store.all<any>('SELECT * FROM ledger_tx ORDER BY id'),
  entries: store.all<any>('SELECT * FROM ledger_entries ORDER BY tx_id, account_id, delta'),
  accounts: store.all<any>('SELECT id, balance, currency FROM accounts ORDER BY id'),
});
const awardRows = (store: Store) => store.all<any>('SELECT player_id, table_id, session, award FROM awards ORDER BY award, player_id');
const meOf = (c: Client) => c.last('me').me;

async function finished(names: string[], store = new Store(':memory:')) {
  const { gs } = setup({}, store);
  const lobby = sngLobby(gs, names);
  seatAll(lobby.all);
  await playToFinish(lobby.room, lobby.all);
  await until(() => lobby.all.every((c) => meOf(c).awards && Object.values(meOf(c).awards).some(Boolean) === (awardFor(lobby.room().sng.finish.find((f: any) => f.playerId === c.id).place, names.length) !== null)));
  return { gs, store, ...lobby };
}
const placeOf = (room: () => any, c: Client) => room().sng.finish.find((f: any) => f.playerId === c.id).place as number;

describe('awards: who gets what', () => {
  it('1st = trophy, 2nd = badge (3+ players), 3rd = badge (4+ players); never for last place', () => {
    expect(awardFor(1, 2)).toBe('trophy1');
    expect(awardFor(2, 2)).toBeNull();
    expect([1, 2, 3].map((p) => awardFor(p, 3))).toEqual(['trophy1', 'badge2', null]);
    expect([1, 2, 3, 4].map((p) => awardFor(p, 4))).toEqual(['trophy1', 'badge2', 'badge3', null]);
    expect([1, 2, 3, 4, 5, 6].map((p) => awardFor(p, 6))).toEqual(['trophy1', 'badge2', 'badge3', null, null, null]);
    expect(awardFor(0, 6)).toBeNull();
    expect(awardFor(1, 1)).toBeNull();
  });
  it('a finished 4-player Sit & Go records one trophy and two badges, shown on each profile (me) and in the result view', async () => {
    const f = await finished(['Hosty', 'Ann22', 'Ben22', 'Cal22']);
    const rows = awardRows(f.store);
    expect(rows.map((r) => r.award).sort()).toEqual(['badge2', 'badge3', 'trophy1']);
    for (const c of f.all) {
      const p = placeOf(f.room, c);
      const want = awardFor(p, 4);
      expect(meOf(c).awards).toEqual({ trophy1: want === 'trophy1' ? 1 : 0, badge2: want === 'badge2' ? 1 : 0, badge3: want === 'badge3' ? 1 : 0 });
      await until(() => c.view?.sng?.status === 'finished');
      expect(c.view.sng.me.award).toBe(want);
      expect(c.view.sng.finish.map((r: any) => r.award)).toEqual(['trophy1', 'badge2', 'badge3', null]);
      expect(Object.keys(c.view.sng.finish[0]).sort()).toEqual(['award', 'name', 'place']); // still places only: no chips, no ids
    }
  }, 70000);
  it('a cancelled Sit & Go records no award', async () => {
    const { gs, store } = setup({ sngAwayActMs: 2, graceMs: 20 });
    const { all, room } = sngLobby(gs, ['Hosty', 'Ann22', 'Ben22']);
    seatAll(all);
    await until(() => all[0].view?.hand?.live);
    for (const c of all) gs.disconnect(c.conn);
    await until(() => room().sng.status === 'cancelled', 20000);
    expect(awardRows(store)).toEqual([]);
  }, 30000);
});

describe('awards: cosmetic only, the chip ledger is unchanged', () => {
  it('recording the awards writes no ledger row and moves no chip (awards re-recorded on a frozen ledger: identical snapshot)', async () => {
    const f = await finished(['Hosty', 'Ann22', 'Ben22', 'Cal22']);
    const before = ledgerSnap(f.store);
    const rows = awardRows(f.store);
    f.store.run('DELETE FROM awards'); // test-only: forget the awards, then run the finish again so ONLY the award recording does work
    f.gs.sngSettle(f.room());
    expect(awardRows(f.store)).toEqual(rows);
    expect(ledgerSnap(f.store)).toEqual(before);
    f.gs.sngSettle(f.room()); // a repeat adds nothing (one award per player per Sit & Go)
    expect(awardRows(f.store)).toEqual(rows);
    expect(ledgerSnap(f.store)).toEqual(before);
    for (const c of f.all) expect(bal(f.gs, c)).toBe(STARTING_CHIPS);
    expect(f.gs.wallet.audit()).toEqual({ ok: true, problems: [] });
  }, 70000);
  it('Store.addAward alone leaves the whole ledger byte-for-byte the same and refuses an unknown award', () => {
    const { gs, store } = setup();
    const c = new Client(gs).signup('Solo22');
    const { tableId } = sngLobby(gs, ['Hosty', 'Ann22']);
    const before = ledgerSnap(store);
    for (const a of SNG_AWARDS) store.addAward(c.id, tableId, 1, a, 1);
    expect(ledgerSnap(store)).toEqual(before);
    expect(() => store.addAward(c.id, tableId, 2, 'chips' as any, 1)).toThrow();
    expect(store.awardCounts(c.id)).toEqual({ trophy1: 1, badge2: 0, badge3: 0 }); // same table + session: one award per player, the first one is kept
  });
  it('the awards table has no chip, amount or value column, and the award code never touches the wallet', () => {
    const { store } = setup();
    const cols = store.all<any>('PRAGMA table_info(awards)').map((c) => c.name);
    expect(cols).toEqual(['player_id', 'table_id', 'session', 'award', 'at']);
    const db = read('server/db.ts');
    const body = db.slice(db.indexOf('addAward('), db.indexOf('activeSitgos('));
    expect(body).not.toMatch(/ledger|accounts|wallet|balance|chips/i);
    const g = read('server/game.ts');
    const settle = g.slice(g.indexOf('private sngSettleState('), g.indexOf('private sngBeforeDeal('));
    expect(settle.slice(settle.indexOf('const at'))).not.toMatch(/wallet|ledger|transfer|credit|grant/i);
  });
});

describe('awards persist per player and survive a restart', () => {
  it('after a server restart the same players still have exactly the same profile badges (no duplicates)', async () => {
    const store = new Store(':memory:');
    const f = await finished(['Hosty', 'Ann22', 'Ben22', 'Cal22'], store);
    const want = new Map(f.all.map((c) => [c.id, meOf(c).awards]));
    const tokens = f.all.map((c) => c.token);
    const rows = awardRows(store);
    f.gs.shutdown();
    const b = setup({}, store);
    expect(awardRows(store)).toEqual(rows);
    for (const tok of tokens) {
      const c = new Client(b.gs, '10.0.8.1');
      c.send({ t: 'hello', token: tok });
      const me = meOf(c);
      expect(me.awards).toEqual(want.get(me.id));
      expect(me.chips).toBe(STARTING_CHIPS);
    }
    b.gs.shutdown();
    setup({}, store);
    expect(awardRows(store)).toEqual(rows);
  }, 70000);
  it('awards add up across Sit & Gos for the same player', () => {
    const { gs, store } = setup();
    const c = new Client(gs).signup('Solo22');
    const t1 = sngLobby(gs, ['Hosty', 'Ann22']).tableId;
    const t2 = sngLobby(gs, ['Hosty', 'Ann22']).tableId;
    store.addAward(c.id, t1, 1, 'trophy1', 1);
    store.addAward(c.id, t2, 1, 'trophy1', 2);
    store.addAward(c.id, t2, 2, 'badge3', 3);
    expect(store.awardCounts(c.id)).toEqual({ trophy1: 2, badge2: 0, badge3: 1 });
    c.send({ t: 'hello', token: c.token });
    expect(meOf(c).awards).toEqual({ trophy1: 2, badge2: 0, badge3: 1 });
    expect(gs.wallet.balance(walletId(c.id))).toBe(STARTING_CHIPS);
  });
});

describe('awards: words, art and bundle', () => {
  it('player-facing award text says "profile badges", never chips, money or casino words; all of it lives in shared/strings.ts', () => {
    expect(S.sng.awardsTitle).toBe('Profile badges');
    const all = [S.sng.awardsTitle, S.sng.awardsNote, S.sng.youEarned('x'), S.sng.awardCount(2), S.sng.awardCountLabel('x', 2), ...Object.values(S.sng.awardName)];
    expect(S.sng.youEarned('x')).toMatch(/profile badge/i);
    for (const t of all) expect(t).not.toMatch(/chip|\$|cash|money|prize|jackpot|big win|vip|\bbuy|rebuy|coin|reward/i);
    expect(Object.keys(S.sng.awardName).sort()).toEqual([...SNG_AWARDS].sort());
    const ui = read('client/src/ui/SitGo.tsx');
    const awardUi = ui.slice(ui.indexOf('export function AwardImg'));
    expect(awardUi).not.toMatch(/>\s*[A-Za-z][^<{]*</); // no literal text between tags: every word comes from S
    expect(awardUi).not.toMatch(/(alt|title|aria-label)="[^"]+"/);
  });
  it('the terms say Sit & Go winners may receive cosmetic trophies or badges with no chip, cash or other value (the old prize words are gone)', () => {
    expect(S.termsBody[0]).toContain('Sit & Go winners may receive cosmetic trophies or badges, which have no chip, cash or other value.');
    expect(S.termsBody[0]).not.toMatch(/prize|paid in chips/i);
  });
  it('art comes from the manifest by key (swappable placeholders); every award key is in the manifest and is a webp under /art/', () => {
    const manifest = JSON.parse(read('client/public/art/manifest.json'));
    for (const a of SNG_AWARDS) for (const k of Object.values(AWARD_ART[a])) {
      expect(manifest[k]).toMatch(/^\/art\/(placeholder|final)\/[a-z_]+\.webp$/);
      expect(statSync(join(ROOT, 'client/public', manifest[k])).size).toBeGreaterThan(1000);
    }
    expect(read('client/src/ui/SitGo.tsx')).toMatch(/art\(AWARD_ART\[award\]\[kind\]\)/);
  });
  it('no _src folder and no font file in the shipped client files; the pack check bans _src/ and .ttf', () => {
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
    const files = walk(join(ROOT, 'client/public')).map((f) => f.slice(ROOT.length + 1));
    expect(files.filter((f) => /(^|\/)_src\/|\.(ttf|otf|woff2?)$/i.test(f))).toEqual([]);
    const check = read('tools/check-pack.mjs');
    expect(check).toContain('/(^|\\/)_src\\//');
    expect(check).toMatch(/ttf\|otf\|woff2\?/);
  });
  it('THIRD-PARTY.md has the Fredoka OFL 1.1 line', () => {
    expect(read('THIRD-PARTY.md')).toMatch(/Fredoka.*SIL Open Font License 1\.1/);
  });
});
