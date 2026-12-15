import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { TableSettings } from './engine/settings.ts';
import type { SngState } from './sitgo.ts';
import { isSngAward, type SngAward } from '../shared/sitgo.ts';

/** PLAY = daily chips (player wallets). SESSION = room chips (one ledger per room session,
 *  never mixes with PLAY). REAL = refused in this build. */
export type Currency = 'PLAY' | 'REAL' | 'SESSION';

export interface PlayerRow {
  id: string;
  name: string;
  created_at: number;
}

export interface TableRow {
  id: string;
  name: string;
  host_id: string;
  settings: TableSettings;
  currency: Currency;
  session?: number;
  locked: boolean;
}

export type MemberStatus = 'approved' | 'pending' | 'banned';

export class Store {
  db: DatabaseSync;
  constructor(public file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS players (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        created_ip TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      -- Double-entry ledger. Every chip movement is one ledger_tx whose entries sum to zero.
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,           -- player id, table id, or 'system'
        kind TEXT NOT NULL,            -- wallet | seat | issuer
        currency TEXT NOT NULL CHECK (currency IN ('PLAY','REAL','SESSION')),
        allow_negative INTEGER NOT NULL DEFAULT 0,
        balance INTEGER NOT NULL DEFAULT 0,
        CHECK (allow_negative = 1 OR balance >= 0)
      );
      CREATE TABLE IF NOT EXISTS ledger_tx (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,            -- what: grant | daily | buyin | cashback | hand | rebuy
        reason TEXT NOT NULL,          -- why (human readable)
        actor TEXT NOT NULL,           -- who caused it
        currency TEXT NOT NULL,
        ref TEXT,                      -- table id / hand number
        ts INTEGER NOT NULL            -- when
      );
      CREATE TABLE IF NOT EXISTS ledger_entries (
        tx_id INTEGER NOT NULL REFERENCES ledger_tx(id),
        account_id TEXT NOT NULL REFERENCES accounts(id),
        delta INTEGER NOT NULL,
        currency TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS tables (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        host_id TEXT NOT NULL REFERENCES players(id),
        settings TEXT NOT NULL,
        currency TEXT NOT NULL CHECK (currency IN ('PLAY','REAL')),
        locked INTEGER NOT NULL DEFAULT 0,
        session INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS invites (
        token_hash TEXT PRIMARY KEY,
        code_hash TEXT NOT NULL UNIQUE,
        table_id TEXT NOT NULL REFERENCES tables(id),
        expires_at INTEGER NOT NULL,
        revoked INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS members (
        table_id TEXT NOT NULL REFERENCES tables(id),
        player_id TEXT NOT NULL REFERENCES players(id),
        status TEXT NOT NULL,
        chat_muted INTEGER NOT NULL DEFAULT 0,
        requested_at INTEGER NOT NULL,
        PRIMARY KEY (table_id, player_id)
      );
      CREATE TABLE IF NOT EXISTS seats (
        table_id TEXT NOT NULL REFERENCES tables(id),
        seat INTEGER NOT NULL,
        player_id TEXT NOT NULL REFERENCES players(id),
        PRIMARY KEY (table_id, seat),
        UNIQUE (table_id, player_id)
      );
      CREATE TABLE IF NOT EXISTS chat (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        table_id TEXT NOT NULL REFERENCES tables(id),
        player_id TEXT NOT NULL,
        name TEXT NOT NULL,
        text TEXT NOT NULL,
        ts INTEGER NOT NULL,
        removed INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        table_id TEXT NOT NULL,
        reporter TEXT NOT NULL,
        target TEXT NOT NULL,
        chat_id INTEGER,
        ts INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS blocks (
        player_id TEXT NOT NULL,
        blocked_id TEXT NOT NULL,
        PRIMARY KEY (player_id, blocked_id)
      );
      CREATE TABLE IF NOT EXISTS hands (
        table_id TEXT NOT NULL,
        hand_no INTEGER NOT NULL,
        ended_at INTEGER NOT NULL,
        log TEXT NOT NULL,
        PRIMARY KEY (table_id, hand_no)
      );
      CREATE TABLE IF NOT EXISTS daily_claims (
        player_id TEXT NOT NULL,
        day TEXT NOT NULL,
        ip TEXT NOT NULL,
        PRIMARY KEY (player_id, day)
      );
      CREATE TABLE IF NOT EXISTS items (
        player_id TEXT NOT NULL,
        item_id TEXT NOT NULL,
        source TEXT NOT NULL,
        acquired_at INTEGER NOT NULL,
        PRIMARY KEY (player_id, item_id)
      );
      CREATE TABLE IF NOT EXISTS equipped (
        player_id TEXT NOT NULL,
        slot TEXT NOT NULL,
        item_id TEXT NOT NULL,
        PRIMARY KEY (player_id, slot)
      );
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      -- Sit & Go tournament state (one row per Sit & Go room). Chips live only in the ledger; this is the format state.
      CREATE TABLE IF NOT EXISTS sitgo (
        table_id TEXT PRIMARY KEY REFERENCES tables(id),
        state TEXT NOT NULL
      );
      -- Sit & Go awards: cosmetic profile badges (no chips, no value; nothing here touches the chip ledger). One per player per finished
      -- Sit & Go (table + session), so repeating the finish can't add a second one.
      CREATE TABLE IF NOT EXISTS awards (
        player_id TEXT NOT NULL REFERENCES players(id),
        table_id TEXT NOT NULL REFERENCES tables(id),
        session INTEGER NOT NULL,
        award TEXT NOT NULL CHECK (award IN ('trophy1', 'badge2', 'badge3')),
        at INTEGER NOT NULL,
        PRIMARY KEY (table_id, session, player_id)
      );
      CREATE INDEX IF NOT EXISTS awards_player ON awards(player_id);
    `);
    // Session token activity (sliding expiry, lows Dec 14): last time the token signed in.
    const cols = this.db.prepare('PRAGMA table_info(players)').all() as { name: string }[];
    if (!cols.some((c) => c.name === 'token_seen_at')) {
      this.db.exec('ALTER TABLE players ADD COLUMN token_seen_at INTEGER');
      this.db.exec('UPDATE players SET token_seen_at = created_at WHERE token_seen_at IS NULL');
    }
  }

  private depth = 0;
  /** Nested-safe transaction (savepoints). */
  tx<T>(fn: () => T): T {
    const sp = 'sp' + this.depth;
    this.db.exec(this.depth === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${sp}`);
    this.depth++;
    try {
      const r = fn();
      this.depth--;
      this.db.exec(this.depth === 0 ? 'COMMIT' : `RELEASE ${sp}`);
      return r;
    } catch (e) {
      this.depth--;
      this.db.exec(this.depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
      throw e;
    }
  }

  get<T>(sql: string, ...a: any[]): T | undefined {
    return this.db.prepare(sql).get(...a) as T | undefined;
  }
  all<T>(sql: string, ...a: any[]): T[] {
    return this.db.prepare(sql).all(...a) as T[];
  }
  run(sql: string, ...a: any[]) {
    return this.db.prepare(sql).run(...a);
  }

  // ---- players ----
  createPlayer(id: string, name: string, tokenHash: string, ip: string): PlayerRow {
    this.run('INSERT INTO players (id, name, token_hash, created_ip, created_at) VALUES (?, ?, ?, ?, ?)', id, name, tokenHash, ip, Date.now());
    return this.player(id)!;
  }
  player(id: string) {
    return this.get<PlayerRow>('SELECT id, name, created_at FROM players WHERE id = ?', id);
  }
  playerByTokenHash(h: string) {
    return this.get<PlayerRow & { token_seen_at: number | null }>('SELECT id, name, created_at, token_seen_at FROM players WHERE token_hash = ?', h);
  }
  touchToken(id: string, at: number) {
    this.run('UPDATE players SET token_seen_at = ? WHERE id = ?', at, id);
  }
  signupsFromIpSince(ip: string, since: number): number {
    return Number(this.get<any>('SELECT COUNT(*) AS n FROM players WHERE created_ip = ? AND created_at >= ?', ip, since)!.n);
  }
  rename(id: string, name: string) {
    this.run('UPDATE players SET name = ? WHERE id = ?', name, id);
  }

  // ---- tables ----
  createTable(id: string, name: string, hostId: string, settings: TableSettings, currency: Currency) {
    this.run('INSERT INTO tables (id, name, host_id, settings, currency, locked, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)', id, name, hostId, JSON.stringify(settings), currency, Date.now());
  }
  table(id: string): TableRow | undefined {
    const r = this.get<any>('SELECT * FROM tables WHERE id = ?', id);
    return r ? { id: r.id, name: r.name, host_id: r.host_id, settings: JSON.parse(r.settings), currency: r.currency, locked: !!r.locked, session: Number(r.session) } : undefined;
  }
  setSession(id: string, session: number) {
    this.run('UPDATE tables SET session = ? WHERE id = ?', session, id);
  }
  clearSeats(id: string) {
    this.run('DELETE FROM seats WHERE table_id = ?', id);
  }
  saveSettings(id: string, s: TableSettings) {
    this.run('UPDATE tables SET settings = ? WHERE id = ?', JSON.stringify(s), id);
  }
  setLocked(id: string, locked: boolean) {
    this.run('UPDATE tables SET locked = ? WHERE id = ?', locked ? 1 : 0, id);
  }
  tablesFor(playerId: string) {
    return this.all<any>(`SELECT t.id, t.name, t.host_id = ? AS host, m.status, EXISTS (SELECT 1 FROM sitgo g WHERE g.table_id = t.id) AS sng FROM tables t JOIN members m ON m.table_id = t.id AND m.player_id = ?
      WHERE m.status IN ('approved','pending') ORDER BY t.created_at DESC LIMIT 12`, playerId, playerId)
      .map((r) => ({ id: r.id as string, name: r.name as string, host: !!r.host, status: r.status as MemberStatus, sng: !!r.sng }));
  }
  // ---- Sit & Go ----
  sitgo(tableId: string): SngState | undefined {
    const r = this.get<{ state: string }>('SELECT state FROM sitgo WHERE table_id = ?', tableId);
    return r ? (JSON.parse(r.state) as SngState) : undefined;
  }
  saveSitgo(tableId: string, state: SngState) {
    this.run('INSERT INTO sitgo (table_id, state) VALUES (?, ?) ON CONFLICT(table_id) DO UPDATE SET state = excluded.state', tableId, JSON.stringify(state));
  }
  /** Sit & Gos a server start must close: not finished yet (closed as cancelled; table chips reset). A finished one has nothing left to do:
   *  its result and the table-chip reset are saved in one transaction. */
  /** Records a cosmetic Sit & Go award (idempotent: a repeat for the same table, session and player is ignored). No ledger rows. */
  addAward(playerId: string, tableId: string, session: number, award: SngAward, at: number) {
    if (!isSngAward(award)) throw new Error('bad award');
    this.run('INSERT OR IGNORE INTO awards (player_id, table_id, session, award, at) VALUES (?, ?, ?, ?, ?)', playerId, tableId, session, award, at);
  }
  /** How many of each award a player has (profile badges). */
  awardCounts(playerId: string): Record<SngAward, number> {
    const out: Record<SngAward, number> = { trophy1: 0, badge2: 0, badge3: 0 };
    for (const r of this.all<{ award: string; n: number }>('SELECT award, COUNT(*) AS n FROM awards WHERE player_id = ? GROUP BY award', playerId)) if (isSngAward(r.award)) out[r.award] = r.n;
    return out;
  }
  activeSitgos(): { tableId: string; state: SngState }[] {
    return this.all<{ table_id: string; state: string }>('SELECT table_id, state FROM sitgo')
      .map((r) => ({ tableId: r.table_id, state: JSON.parse(r.state) as SngState }))
      .filter((x) => x.state.status === 'registering' || x.state.status === 'running');
  }

  // ---- invites ----
  addInvite(tokenHash: string, codeHash: string, tableId: string, expiresAt: number) {
    this.run('UPDATE invites SET revoked = 1 WHERE table_id = ?', tableId);
    this.run('INSERT INTO invites (token_hash, code_hash, table_id, expires_at) VALUES (?, ?, ?, ?)', tokenHash, codeHash, tableId, expiresAt);
  }
  inviteBy(field: 'token_hash' | 'code_hash', h: string) {
    return this.get<{ table_id: string; expires_at: number; revoked: number }>(`SELECT table_id, expires_at, revoked FROM invites WHERE ${field} = ?`, h);
  }

  // ---- members ----
  member(tableId: string, playerId: string) {
    return this.get<{ status: MemberStatus; chat_muted: number }>('SELECT status, chat_muted FROM members WHERE table_id = ? AND player_id = ?', tableId, playerId);
  }
  setMember(tableId: string, playerId: string, status: MemberStatus) {
    this.run(`INSERT INTO members (table_id, player_id, status, requested_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(table_id, player_id) DO UPDATE SET status = excluded.status`, tableId, playerId, status, Date.now());
  }
  removeMember(tableId: string, playerId: string) {
    this.run('DELETE FROM members WHERE table_id = ? AND player_id = ?', tableId, playerId);
  }
  setChatMuted(tableId: string, playerId: string, muted: boolean) {
    this.run('UPDATE members SET chat_muted = ? WHERE table_id = ? AND player_id = ?', muted ? 1 : 0, tableId, playerId);
  }
  members(tableId: string) {
    return this.all<{ player_id: string; name: string; status: MemberStatus; chat_muted: number }>(
      'SELECT m.player_id, p.name, m.status, m.chat_muted FROM members m JOIN players p ON p.id = m.player_id WHERE m.table_id = ? ORDER BY m.requested_at', tableId);
  }

  // ---- seats ----
  seats(tableId: string) {
    return this.all<{ seat: number; player_id: string; name: string }>('SELECT s.seat, s.player_id, p.name FROM seats s JOIN players p ON p.id = s.player_id WHERE s.table_id = ?', tableId);
  }
  addSeat(tableId: string, seat: number, playerId: string) {
    this.run('INSERT INTO seats (table_id, seat, player_id) VALUES (?, ?, ?)', tableId, seat, playerId);
  }
  deleteSeat(tableId: string, playerId: string) {
    this.run('DELETE FROM seats WHERE table_id = ? AND player_id = ?', tableId, playerId);
  }

  // ---- chat / moderation ----
  addChat(tableId: string, playerId: string, name: string, text: string, ts: number): number {
    return Number(this.run('INSERT INTO chat (table_id, player_id, name, text, ts) VALUES (?, ?, ?, ?, ?)', tableId, playerId, name, text, ts).lastInsertRowid);
  }
  chatById(id: number) {
    return this.get<{ id: number; table_id: string; player_id: string }>('SELECT id, table_id, player_id FROM chat WHERE id = ?', id);
  }
  removeChat(id: number) {
    this.run('UPDATE chat SET removed = 1 WHERE id = ?', id);
  }
  recentChat(tableId: string, n = 60) {
    const rows = this.all<{ id: number; player_id: string; name: string; text: string; ts: number }>(
      'SELECT id, player_id, name, text, ts FROM chat WHERE table_id = ? AND removed = 0 ORDER BY id DESC LIMIT ?', tableId, n);
    return rows.reverse();
  }
  addReport(tableId: string, reporter: string, target: string, chatId: number | null) {
    this.run('INSERT INTO reports (table_id, reporter, target, chat_id, ts) VALUES (?, ?, ?, ?, ?)', tableId, reporter, target, chatId, Date.now());
  }
  reports(tableId: string) {
    return this.all<{ id: number; reporter: string; target: string; chat_id: number | null; ts: number; text: string | null }>(
      `SELECT r.id, r.reporter, r.target, r.chat_id, r.ts, c.text FROM reports r LEFT JOIN chat c ON c.id = r.chat_id WHERE r.table_id = ? ORDER BY r.id DESC LIMIT 30`, tableId);
  }
  setBlock(playerId: string, blocked: string, on: boolean) {
    if (on) this.run('INSERT OR IGNORE INTO blocks (player_id, blocked_id) VALUES (?, ?)', playerId, blocked);
    else this.run('DELETE FROM blocks WHERE player_id = ? AND blocked_id = ?', playerId, blocked);
  }
  blockedBy(playerId: string): Set<string> {
    return new Set(this.all<{ blocked_id: string }>('SELECT blocked_id FROM blocks WHERE player_id = ?', playerId).map((r) => r.blocked_id));
  }

  // ---- hand history ----
  saveHand(tableId: string, handNo: number, log: object) {
    this.run('INSERT OR REPLACE INTO hands (table_id, hand_no, ended_at, log) VALUES (?, ?, ?, ?)', tableId, handNo, Date.now(), JSON.stringify(log));
  }
  hands(tableId: string, limit = 500): any[] {
    return this.all<{ log: string }>('SELECT log FROM hands WHERE table_id = ? ORDER BY hand_no DESC LIMIT ?', tableId, limit).map((r) => JSON.parse(r.log)).reverse();
  }
  lastHandNo(tableId: string): number {
    return Number(this.get<any>('SELECT COALESCE(MAX(hand_no), 0) AS n FROM hands WHERE table_id = ?', tableId)!.n);
  }

  // ---- daily ----
  dailyClaimsFromIp(ip: string, day: string): number {
    return Number(this.get<any>('SELECT COUNT(*) AS n FROM daily_claims WHERE ip = ? AND day = ?', ip, day)!.n);
  }
  lastDaily(playerId: string): string | null {
    return (this.get<any>('SELECT MAX(day) AS d FROM daily_claims WHERE player_id = ?', playerId)?.d as string | null) ?? null;
  }
  recordDaily(playerId: string, day: string, ip: string) {
    this.run('INSERT INTO daily_claims (player_id, day, ip) VALUES (?, ?, ?)', playerId, day, ip);
  }

  // ---- cosmetics ----
  grantItem(playerId: string, itemId: string, source: string) {
    this.run('INSERT OR IGNORE INTO items (player_id, item_id, source, acquired_at) VALUES (?, ?, ?, ?)', playerId, itemId, source, Date.now());
  }
  ownedItems(playerId: string): string[] {
    return this.all<{ item_id: string }>('SELECT item_id FROM items WHERE player_id = ? ORDER BY acquired_at', playerId).map((r) => r.item_id);
  }
  equip(playerId: string, slot: string, itemId: string) {
    this.run('INSERT INTO equipped (player_id, slot, item_id) VALUES (?, ?, ?) ON CONFLICT(player_id, slot) DO UPDATE SET item_id = excluded.item_id', playerId, slot, itemId);
  }
  equipped(playerId: string): Record<string, string> {
    const o: Record<string, string> = {};
    for (const r of this.all<{ slot: string; item_id: string }>('SELECT slot, item_id FROM equipped WHERE player_id = ?', playerId)) o[r.slot] = r.item_id;
    return o;
  }

  /** Daily backup: copies the database once per day into data/backups/. Never deletes. */
  backup(day: string): string | null {
    if (this.file === ':memory:') return null;
    const dir = join(dirname(this.file), 'backups');
    mkdirSync(dir, { recursive: true });
    const target = join(dir, `poker-${day}.db`);
    if (existsSync(target)) return null;
    this.db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    return target;
  }
}
