import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { TableSettings } from './engine/settings.ts';

export const STARTING_CHIPS = 10000;
export const DAILY_CHIPS = 5000;

export interface PlayerRow {
  id: string;
  name: string;
  chips: number;
  last_daily: string | null;
}

export class Store {
  db: DatabaseSync;
  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS players (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        chips INTEGER NOT NULL CHECK (chips >= 0),
        last_daily TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS tables (
        code TEXT PRIMARY KEY,
        host_id TEXT NOT NULL REFERENCES players(id),
        settings TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS seats (
        table_code TEXT NOT NULL REFERENCES tables(code),
        seat INTEGER NOT NULL,
        player_id TEXT NOT NULL REFERENCES players(id),
        stack INTEGER NOT NULL CHECK (stack >= 0),
        PRIMARY KEY (table_code, seat),
        UNIQUE (table_code, player_id)
      );
      CREATE TABLE IF NOT EXISTS chat (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        table_code TEXT NOT NULL REFERENCES tables(code),
        player_id TEXT NOT NULL,
        name TEXT NOT NULL,
        text TEXT NOT NULL,
        ts INTEGER NOT NULL
      );
    `);
  }

  tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  createPlayer(id: string, name: string, tokenHash: string): PlayerRow {
    this.db.prepare('INSERT INTO players (id, name, token_hash, chips, last_daily, created_at) VALUES (?, ?, ?, ?, NULL, ?)')
      .run(id, name, tokenHash, STARTING_CHIPS, Date.now());
    return this.player(id)!;
  }

  player(id: string): PlayerRow | undefined {
    return this.db.prepare('SELECT id, name, chips, last_daily FROM players WHERE id = ?').get(id) as PlayerRow | undefined;
  }

  playerByTokenHash(h: string): PlayerRow | undefined {
    return this.db.prepare('SELECT id, name, chips, last_daily FROM players WHERE token_hash = ?').get(h) as PlayerRow | undefined;
  }

  rename(id: string, name: string) {
    this.db.prepare('UPDATE players SET name = ? WHERE id = ?').run(name, id);
  }

  /** Adjust wallet; refuses to go negative. */
  addChips(id: string, delta: number) {
    if (!Number.isSafeInteger(delta)) throw new Error('bad delta');
    const r = this.db.prepare('UPDATE players SET chips = chips + ? WHERE id = ? AND chips + ? >= 0').run(delta, id, delta);
    if (r.changes !== 1) throw new Error('wallet update refused');
  }

  setLastDaily(id: string, day: string) {
    this.db.prepare('UPDATE players SET last_daily = ? WHERE id = ?').run(day, id);
  }

  createTable(code: string, hostId: string, settings: TableSettings) {
    this.db.prepare('INSERT INTO tables (code, host_id, settings, created_at) VALUES (?, ?, ?, ?)').run(code, hostId, JSON.stringify(settings), Date.now());
  }

  table(code: string): { code: string; host_id: string; settings: TableSettings } | undefined {
    const r = this.db.prepare('SELECT code, host_id, settings FROM tables WHERE code = ?').get(code) as any;
    return r ? { code: r.code, host_id: r.host_id, settings: JSON.parse(r.settings) } : undefined;
  }

  saveSettings(code: string, s: TableSettings) {
    this.db.prepare('UPDATE tables SET settings = ? WHERE code = ?').run(JSON.stringify(s), code);
  }

  seats(code: string): { seat: number; player_id: string; stack: number; name: string }[] {
    return this.db.prepare('SELECT s.seat, s.player_id, s.stack, p.name FROM seats s JOIN players p ON p.id = s.player_id WHERE s.table_code = ?').all(code) as any;
  }

  upsertSeat(code: string, seat: number, playerId: string, stack: number) {
    this.db.prepare('INSERT INTO seats (table_code, seat, player_id, stack) VALUES (?, ?, ?, ?) ON CONFLICT(table_code, seat) DO UPDATE SET player_id = excluded.player_id, stack = excluded.stack')
      .run(code, seat, playerId, stack);
  }

  deleteSeat(code: string, playerId: string) {
    this.db.prepare('DELETE FROM seats WHERE table_code = ? AND player_id = ?').run(code, playerId);
  }

  tablesFor(playerId: string): { code: string; host: boolean; seated: boolean }[] {
    return this.db.prepare(`
      SELECT t.code, t.host_id = ? AS host, EXISTS(SELECT 1 FROM seats s WHERE s.table_code = t.code AND s.player_id = ?) AS seated
      FROM tables t WHERE t.host_id = ? OR EXISTS(SELECT 1 FROM seats s WHERE s.table_code = t.code AND s.player_id = ?)
      ORDER BY t.created_at DESC LIMIT 10`).all(playerId, playerId, playerId, playerId).map((r: any) => ({ code: r.code, host: !!r.host, seated: !!r.seated }));
  }

  addChat(code: string, playerId: string, name: string, text: string, ts: number): number {
    const r = this.db.prepare('INSERT INTO chat (table_code, player_id, name, text, ts) VALUES (?, ?, ?, ?, ?)').run(code, playerId, name, text, ts);
    return Number(r.lastInsertRowid);
  }

  recentChat(code: string, n = 50): { id: number; player_id: string; name: string; text: string; ts: number }[] {
    const rows = this.db.prepare('SELECT id, player_id, name, text, ts FROM chat WHERE table_code = ? ORDER BY id DESC LIMIT ?').all(code, n) as any[];
    return rows.reverse();
  }

  /** Sum of all chips in wallets and seats (for conservation checks). */
  totalChips(): number {
    const a = (this.db.prepare('SELECT COALESCE(SUM(chips),0) AS c FROM players').get() as any).c;
    const b = (this.db.prepare('SELECT COALESCE(SUM(stack),0) AS c FROM seats').get() as any).c;
    return Number(a) + Number(b);
  }
}
