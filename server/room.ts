// One table room: seats, connections, timers and hand state. Moved unchanged from game.ts in the cleanup round.
import { Table } from './engine/table.ts';
import type { OddsResult } from './engine/odds.ts';
import type { Currency, TableRow } from './db.ts';
import { seatId } from './wallet.ts';
import type { Bucket } from './ratelimit.ts';
import { newServerSeed, commitOf } from './fair.ts';
import type { HandRecord } from './history.ts';
import type { SngState } from './sitgo.ts';
import type { GameServer } from './game.ts';

export interface Conn {
  id: string;
  ip: string;
  send: (msg: object) => void;
  close: () => void;
  playerId: string | null;
  room: Room | null;
  bucket: Bucket;
}

interface CurrentHand {
  record: HandRecord;
}

export class Room {
  table: Table;
  conns = new Set<Conn>();
  running = false;
  turnDeadline = 0;
  turnTimer: NodeJS.Timeout | null = null;
  timerKey = '';
  nextTimer: NodeJS.Timeout | null = null;
  levelTimer: NodeJS.Timeout | null = null;
  /** Sit & Go state (null for cash tables). */
  sng: SngState | null = null;
  /** Sit & Go: a seated player acted themselves (an accepted 'act' message) in the current hand. Reset at each deal. */
  sngActed = false;
  /** Sit & Go: the end (recording the result or the idle cancel) failed and was rolled back. The tournament is stopped
   *  (the saved state is still 'running') and the next server start returns them. Players see a notice. Memory only. */
  sngPaused = false;
  /** Normal (full) deadline of the current turn; the turn timer may be shorter while the player is away. */
  turnFullDeadline = 0;
  runoutTimer: NodeJS.Timeout | null = null;
  lastHandIds = new Map<number, string>();
  timeouts = new Map<string, number>();
  awayReason = new Map<string, 'disconnect' | 'timeouts'>();
  nextSeed = newServerSeed();
  nextCommit = commitOf(this.nextSeed);
  clientSeeds = new Map<string, { commit: string; seed: string }>();
  current: CurrentHand | null = null;
  lastRecord: HandRecord | null = null;
  odds: OddsResult | null = null;
  oddsBoard = -1;
  invite: { token: string; code: string; expiresAt: number } | null = null;
  session = 1; // room-chip session number (SESSION ledger accounts are per session)
  constructor(public row: TableRow, private gs: GameServer) {
    this.table = new Table(row.settings);
  }
  seatAcct(playerId: string) {
    return seatId(this.id, this.session, playerId);
  }
  get id() {
    return this.row.id;
  }
  get hostId() {
    return this.row.host_id;
  }
  isConnected(playerId: string): boolean {
    return this.gs.isOnline(playerId);
  }
  watcherCount(): number {
    const ids = new Set([...this.conns].map((c) => c.playerId));
    for (const s of this.table.seats) if (s) ids.delete(s.playerId);
    return ids.size;
  }
  cosmetics(playerId: string) {
    return this.gs.shop.locker(playerId).equipped;
  }
  pendingRequests() {
    return this.gs.store.members(this.id).filter((m) => m.status === 'pending').map((m) => ({ playerId: m.player_id, name: m.name }));
  }
  memberList() {
    return this.gs.store.members(this.id).filter((m) => m.status !== 'pending').map((m) => ({ playerId: m.player_id, name: m.name, status: m.status, chatMuted: !!m.chat_muted }));
  }
}

