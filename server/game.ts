// Authoritative game server: rooms, sessions, invites, moderation, timers, fairness.
// Transport-agnostic (see main.ts). The server decides everything; clients only ask.
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { Table } from './engine/table.ts';
import { cardToString } from './engine/cards.ts';
import { validateSettings, DEFAULT_SETTINGS } from './engine/settings.ts';
import { allInOdds, OddsResult } from './engine/odds.ts';
import { Store, Currency, TableRow } from './db.ts';
import { Wallet, WalletError, walletId, seatId, roomIssuerId } from './wallet.ts';
import { claimDaily, canClaim, dayKey } from './daily.ts';
import { parseClientMsg, cleanName, nameKey, isReservedName, cleanTableName, cleanChat, ClientMsg, ID_ALPHABET } from './validate.ts';
import { Bucket, KeyedLimiter } from './ratelimit.ts';

// Lows (red-team 2026-12-14): cap open sockets per IP and per signed-in player.
export const MAX_SOCKETS_PER_IP = 20;
export const MAX_SOCKETS_PER_PLAYER = 5;
export const TOKEN_IDLE_MS = 30 * 86400000;
import { buildView } from './view.ts';
import { deckFor, newServerSeed, commitOf, positionCommitments } from './fair.ts';
import { HandRecord, historyText } from './history.ts';
import { fairPlayFlags } from './collusion.ts';
import { Shop, isTipAmount } from './shop.ts';
import { personalStats } from './stats.ts';
import { ITEM, CATALOG } from '../shared/catalog.ts';
import { maskBadWords } from '../shared/filter.ts';
import { isQuickChatId } from '../shared/quickchat.ts';
import { currencyAllowed } from './realmoney.ts';
import { SngState, SngFinish, LEGACY_ESCROW_PREFIX, assignPlaces, rankByChips } from './sitgo.ts';
import { SNG_STACK, SNG_LEVELS, SNG_LEVEL_MS_DEFAULT, SNG_TURN_SECONDS, SNG_IDLE_HANDS, SNG_OVERTIME_LEVELS, awardFor } from '../shared/sitgo.ts';

export interface Conn {
  id: string;
  ip: string;
  send: (msg: object) => void;
  close: () => void;
  playerId: string | null;
  room: Room | null;
  bucket: Bucket;
}

export interface GameOptions {
  now?: () => number;
  dayOffset?: () => number; // test hook only: shifts the server's calendar day
  timeZone?: string;
  resultMs?: number;
  startMs?: number;
  runoutMs?: number;
  graceMs?: number; // reconnect grace before a disconnected player's turn is auto-played
  inviteHours?: number;
  /** Length of one Sit & Go blind level in ms. Server config only (POKER_SNG_LEVEL_MS); never settable by a client. */
  sngLevelMs?: number;
  /** Sit & Go: how soon after the reconnect grace an away player's turn is played for them (check, else fold). Default 1200. */
  sngAwayActMs?: number;
  signupsPerIpPerDay?: number;
  dailyPerIpPerDay?: number;
  log?: (...a: unknown[]) => void;
  /** Debug trace (off unless the server is started with POKER_DEBUG_LOG): structured events, no behavior change. */
  debug?: ((event: string, data: Record<string, unknown>) => void) | null;
}

export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
const randomId = (n: number) => Array.from({ length: n }, () => ID_ALPHABET[randomInt(ID_ALPHABET.length)]).join('');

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

export class GameServer {
  rooms = new Map<string, Room>();
  conns = new Set<Conn>();
  wallet: Wallet;
  shop: Shop;
  offlineSince = new Map<string, number>();
  lastIp = new Map<string, string>();
  private now: () => number;
  private opts: Required<GameOptions>;
  private helloLimiter: KeyedLimiter;
  private inviteLimiter: KeyedLimiter;
  private chatLimiter: KeyedLimiter;
  private renameLimiter: KeyedLimiter;
  private actionLimiter: KeyedLimiter; // #40: one rename per player per 10 minutes
  private emoteLimiter: KeyedLimiter;
  private createLimiter: KeyedLimiter;
  private blockCache = new Map<string, Set<string>>();

  constructor(public store: Store, opts: GameOptions = {}) {
    this.now = opts.now ?? Date.now;
    this.opts = {
      now: this.now,
      dayOffset: opts.dayOffset ?? (() => 0),
      timeZone: opts.timeZone ?? 'America/Los_Angeles',
      resultMs: opts.resultMs ?? 4500,
      startMs: opts.startMs ?? 1500,
      runoutMs: opts.runoutMs ?? 1600,
      graceMs: opts.graceMs ?? 45000,
      inviteHours: opts.inviteHours ?? 24,
      sngLevelMs: opts.sngLevelMs ?? SNG_LEVEL_MS_DEFAULT,
      sngAwayActMs: opts.sngAwayActMs ?? 1200,
      signupsPerIpPerDay: opts.signupsPerIpPerDay ?? 8,
      dailyPerIpPerDay: opts.dailyPerIpPerDay ?? 5,
      log: opts.log ?? (() => {}),
      debug: opts.debug ?? null,
    };
    this.wallet = new Wallet(store, this.now);
    this.shop = new Shop(store);
    this.helloLimiter = new KeyedLimiter(30, 0.5, this.now);
    this.inviteLimiter = new KeyedLimiter(20, 20 / 600, this.now);
    this.chatLimiter = new KeyedLimiter(5, 0.5, this.now);
    this.renameLimiter = new KeyedLimiter(1, 1 / 600, this.now);
    this.actionLimiter = new KeyedLimiter(30, 10, this.now);
    this.emoteLimiter = new KeyedLimiter(3, 0.5, this.now);
    this.createLimiter = new KeyedLimiter(10, 10 / 600, this.now);
    this.recoverSitGos();
  }

  /** Debug trace helper: no-op unless a debug sink was given. */
  private dbg(event: string, data: Record<string, unknown> = {}) {
    if (this.opts.debug) this.opts.debug(event, data);
  }
  private curMsg = '';
  private seatSummary(room: Room) {
    return {
      host: room.row.host_id.slice(0, 8),
      running: room.running,
      seats: room.table.seats.map((x, i) => (x ? `${i}:${x.playerId.slice(0, 4)}${x.stack > 0 ? '' : ' bust'}${x.sittingOut ? ' out' : ''}${x.leaving ? ' leaving' : ''}${this.isOnline(x.playerId) ? '' : ' offline'}` : null)).filter(Boolean),
      eligible: room.table.eligibleSeats(),
      roomConns: [...room.conns].map((c) => `${c.id.slice(0, 4)}/${c.playerId?.slice(0, 4) ?? '-'}`),
    };
  }
  private noStartReason(room: Room) {
    const t = room.table;
    if (!room.running) return 'paused (room not running)';
    if (t.hand && !t.hand.isComplete) return 'hand in progress';
    return `fewer than 2 eligible seats: ${JSON.stringify(this.seatSummary(room))}`;
  }

  today(): string {
    return dayKey(this.now() + this.opts.dayOffset() * 86400000, this.opts.timeZone);
  }

  isOnline(playerId: string): boolean {
    for (const c of this.conns) if (c.playerId === playerId) return true;
    return false;
  }

  // ---------- connection lifecycle ----------
  connect(ip: string, send: (m: object) => void, close: () => void): Conn {
    const c: Conn = { id: randomUUID(), ip, send, close, playerId: null, room: null, bucket: new Bucket(40, 20, this.now) };
    let sameIp = 0;
    for (const o of this.conns) if (o.ip === ip) sameIp++;
    if (sameIp >= MAX_SOCKETS_PER_IP) {
      this.dbg('conn refused', { ip, sameIp });
      close();
      return c;
    }
    this.conns.add(c);
    this.dbg('conn+', { conn: c.id.slice(0, 8), ip: c.ip, total: this.conns.size });
    return c;
  }

  disconnect(c: Conn) {
    this.dbg('conn-', { conn: c.id.slice(0, 8), player: c.playerId?.slice(0, 8) ?? null, room: c.room?.id ?? null, total: this.conns.size - 1 });
    this.conns.delete(c);
    if (c.playerId && !this.isOnline(c.playerId)) {
      this.offlineSince.set(c.playerId, this.now());
      this.sngRetimeFor(c.playerId, true); // Sit & Go: a player who goes away during their turn does not keep the full turn time
    }
    const room = c.room;
    if (room) {
      this.dbg('room-conn-', { conn: c.id.slice(0, 8), player: c.playerId?.slice(0, 8) ?? null, room: room.id, why: 'socket closed', roomConns: room.conns.size - 1 });
      room.conns.delete(c);
      this.broadcast(room);
    }
  }

  receive(c: Conn, raw: string) {
    if (!c.bucket.take()) return this.err(c, 'slowDown');
    const m = parseClientMsg(raw);
    if (!m) return this.err(c, 'badRequest');
    try {
      this.curMsg = `${m.t}@${c.playerId?.slice(0, 4) ?? '-'}/${c.id.slice(0, 4)}`;
      this.handle(c, m);
    } catch (e) {
      if (e instanceof WalletError) return this.err(c, e.code === 'insufficientChips' ? 'notEnoughChips' : e.code);
      this.opts.log('handler error', e);
      this.err(c, 'serverError');
    }
  }

  private err(c: Conn, code: string) {
    this.dbg('reject', { conn: c.id.slice(0, 8), player: c.playerId?.slice(0, 8) ?? null, inRoom: c.room?.id ?? null, msg: this.curMsg, code });
    c.send({ t: 'error', code });
  }

  private meMsg(playerId: string) {
    const p = this.store.player(playerId)!;
    return {
      t: 'me',
      me: {
        id: p.id,
        name: p.name,
        chips: this.wallet.balance(walletId(p.id)),
        canClaim: canClaim(this.store.lastDaily(p.id), this.today()),
        tables: this.store.tablesFor(p.id),
        locker: this.shop.locker(p.id),
        awards: this.store.awardCounts(p.id), // cosmetic profile badges (Sit & Go places), not chips
      },
    };
  }

  /** True if another member of any table this player is a member of has the same folded name. */
  private nameTakenAtMyTables(pid: string, name: string): boolean {
    const key = nameKey(name);
    for (const r of this.rooms.values()) {
      if (!this.store.member(r.id, pid)) continue;
      for (const mem of this.store.members(r.id)) {
        if (mem.player_id === pid) continue;
        const other = { name: mem.name };
        if (other && nameKey(other.name) === key) return true;
      }
    }
    return false;
  }

  sendMe(playerId: string) {
    if (!this.store.player(playerId)) return;
    const msg = this.meMsg(playerId);
    for (const c of this.conns) if (c.playerId === playerId) c.send(msg);
  }

  private blocks(playerId: string): Set<string> {
    let b = this.blockCache.get(playerId);
    if (!b) {
      b = this.store.blockedBy(playerId);
      this.blockCache.set(playerId, b);
    }
    return b;
  }

  private markOnline(c: Conn, playerId: string): boolean {
    let mine = 0;
    for (const o of this.conns) if (o !== c && o.playerId === playerId) mine++;
    if (mine >= MAX_SOCKETS_PER_PLAYER) {
      this.err(c, 'tooManySockets');
      c.close();
      return false;
    }
    c.playerId = playerId;
    this.dbg('online', { conn: c.id.slice(0, 8), player: playerId.slice(0, 8), wasOfflineMs: this.offlineSince.has(playerId) ? this.now() - this.offlineSince.get(playerId)! : null });
    const wasOffline = this.offlineSince.delete(playerId);
    this.lastIp.set(playerId, c.ip);
    if (wasOffline) this.sngRetimeFor(playerId, false); // back in time: the normal turn deadline applies again
    // Back from a disconnect: clear "away" that the disconnect caused.
    for (const r of this.rooms.values()) {
      const i = r.table.seatOf(playerId);
      if (i >= 0 && r.awayReason.get(playerId) === 'disconnect') {
        r.table.seats[i]!.sittingOut = false;
        r.awayReason.delete(playerId);
        r.timeouts.set(playerId, 0);
        this.broadcast(r);
        this.maybeStart(r, false, 'player back online');
      }
    }
    return true;
  }

  private handle(c: Conn, m: ClientMsg) {
    if (m.t === 'ping') return c.send({ t: 'pong' });
    if (m.t === 'hello') {
      if (!this.helloLimiter.take(c.ip)) return this.err(c, 'slowDown');
      const p = this.store.playerByTokenHash(hashToken(m.token));
      if (!p) return this.err(c, 'badSession');
      // Sliding expiry: a session token unused for 30 days stops working.
      if (this.now() - (p.token_seen_at ?? p.created_at) > TOKEN_IDLE_MS) return this.err(c, 'sessionExpired');
      this.store.touchToken(p.id, this.now());
      if (!this.markOnline(c, p.id)) return;
      c.send(this.meMsg(p.id));
      return;
    }
    if (m.t === 'signup') {
      const name = cleanName(m.name);
      if (!name) return this.err(c, 'badName');
      if (isReservedName(name)) return this.err(c, 'reservedName');
      // Anti chip-farming: limit new accounts per network per day.
      if (this.store.signupsFromIpSince(c.ip, this.now() - 86400000) >= this.opts.signupsPerIpPerDay) return this.err(c, 'signupLimit');
      const token = randomBytes(32).toString('base64url');
      const id = randomUUID();
      this.store.tx(() => {
        this.store.createPlayer(id, name, hashToken(token), c.ip);
        this.wallet.openPlayer(id);
        this.shop.grantStarters(id);
        // Varied tables: each new player starts with one of the free characters (they can change it).
        const free = CATALOG.filter((i) => i.slot === 'avatar' && i.starter);
        const n = this.store.get<{ n: number }>('SELECT COUNT(*) AS n FROM players')!.n;
        this.shop.equip(id, free[((Number(n) - 1) * 3) % free.length].id); // new players cycle through the 8 adults
      });
      if (!this.markOnline(c, id)) return;
      this.store.touchToken(id, this.now());
      c.send({ t: 'session', token });
      c.send(this.meMsg(id));
      return;
    }
    if (!c.playerId) return this.err(c, 'signInFirst');
    // Lows: per-player limit on game actions (across all of that player's sockets), on top of the per-socket limit.
    if (!this.actionLimiter.take(c.playerId)) return this.err(c, 'slowDown');
    const pid = c.playerId;
    const me = this.store.player(pid);
    if (!me) return this.err(c, 'badSession');

    switch (m.t) {
      case 'rename': {
        const name = cleanName(m.name);
        if (!name) return this.err(c, 'badName');
        if (isReservedName(name)) return this.err(c, 'reservedName');
        if (this.nameTakenAtMyTables(pid, name)) return this.err(c, 'nameTaken');
        if (name !== me.name && !this.renameLimiter.take(pid)) return this.err(c, 'renameLimit');
        this.store.rename(pid, name);
        for (const r of this.rooms.values()) {
          const i = r.table.seatOf(pid);
          if (i >= 0) {
            r.table.seats[i]!.name = name;
            this.broadcast(r);
          }
        }
        return this.sendMe(pid);
      }
      case 'stats':
        return c.send({ t: 'stats', stats: personalStats(this.store, pid) });
      case 'claimDaily': {
        const r = claimDaily(this.store, this.wallet, pid, this.today(), c.ip, this.opts.dailyPerIpPerDay);
        if (!r.ok) return this.err(c, r.error);
        c.send({ t: 'notice', code: 'dailyClaimed', amount: r.amount });
        return this.sendMe(pid);
      }
      case 'equip': {
        const r = this.shop.equip(pid, m.item);
        if (!r.ok) return this.err(c, r.error);
        this.sendMe(pid);
        for (const room of this.rooms.values()) if (room.table.seatOf(pid) >= 0) this.broadcast(room);
        return;
      }
      case 'checkout': {
        // Checkout adapter is OFF in this build: always refused, nothing is charged.
        const priced = this.shop.priceCart(pid, m.cart);
        if (!priced.ok) return this.err(c, priced.error);
        const r = this.shop.startCheckout(pid, m.cart);
        if (!r.ok) return c.send({ t: 'checkoutClosed', items: priced.itemIds, cents: priced.cents });
        return this.err(c, 'shopClosed'); // unreachable while CHECKOUT_ENABLED is false
      }
      case 'tip': {
        // Support the app (tip jar). OFF: refused, nothing charged. No recipient: app owner only.
        if (!isTipAmount(m.cents)) return this.err(c, 'badRequest');
        const r = this.shop.startTip(pid, m.cents);
        if (!r.ok) return c.send({ t: 'checkoutClosed', kind: 'tip', items: [], cents: m.cents });
        return this.err(c, 'shopClosed'); // unreachable while CHECKOUT_ENABLED is false
      }
      case 'block': {
        if (m.playerId === pid) return this.err(c, 'badRequest');
        this.store.setBlock(pid, m.playerId, m.on);
        this.blockCache.delete(pid);
        c.send({ t: 'blocks', ids: [...this.blocks(pid)] });
        if (c.room) this.sendChatHistory(c, c.room);
        return;
      }
      case 'createTable': {
        const name = cleanTableName(m.name);
        if (!name) return this.err(c, 'badTableName');
        const v = validateSettings(m.settings ?? DEFAULT_SETTINGS);
        if (!v.ok) return this.err(c, v.error);
        const currency: Currency = 'PLAY';
        if (!currencyAllowed(currency)) return this.err(c, 'realMoneyOff');
        if (!this.createLimiter.take(pid)) return this.err(c, 'slowDown');
        let id = randomId(16);
        while (this.store.table(id)) id = randomId(16);
        this.store.tx(() => {
          this.store.createTable(id, name, pid, v.value, currency);
          this.store.setMember(id, pid, 'approved');
        });
        const room = this.loadRoom(id)!;
        this.makeInvite(room);
        this.joinRoom(c, room);
        return this.sendMe(pid);
      }
      case 'createSitGo': {
        const name = cleanTableName(m.name);
        if (!name) return this.err(c, 'badTableName');
        if (!this.createLimiter.take(pid)) return this.err(c, 'slowDown');
        let id = randomId(16);
        while (this.store.table(id)) id = randomId(16);
        const settings = { smallBlind: SNG_LEVELS[0].sb, bigBlind: SNG_LEVELS[0].bb, startingStack: SNG_STACK, maxSeats: m.seats, turnSeconds: SNG_TURN_SECONDS };
        const state: SngState = { status: 'registering', seats: m.seats, entrants: [], level: 0, levelEndsAt: 0, startedAt: 0, finish: [] };
        this.store.tx(() => {
          this.store.createTable(id, name, pid, settings, 'PLAY');
          this.store.setMember(id, pid, 'approved');
          this.store.saveSitgo(id, state);
        });
        const room = this.loadRoom(id)!;
        this.makeInvite(room);
        this.joinRoom(c, room);
        return this.sendMe(pid);
      }
      case 'openTable': {
        const room = this.loadRoom(m.id);
        if (!room) return this.err(c, 'noTable');
        const mem = this.store.member(room.id, pid);
        if (!mem) return this.err(c, 'notMember');
        if (mem.status === 'banned') return this.err(c, 'banned');
        if (mem.status === 'pending') return c.send({ t: 'pending', table: { id: room.id, name: room.row.name } });
        return this.joinRoom(c, room);
      }
      case 'useInvite': {
        if (!this.inviteLimiter.take(c.ip)) return this.err(c, 'slowDown');
        const inv = m.token ? this.store.inviteBy('token_hash', hashToken(m.token)) : this.store.inviteBy('code_hash', hashToken(m.code!));
        if (!inv) return this.err(c, 'badInvite');
        const room = this.loadRoom(inv.table_id);
        if (!room) return this.err(c, 'badInvite');
        // Membership comes first: an approved member who opens an old, replaced or expired link just walks in. Only
        // someone who is not a member yet needs a live (not revoked, not expired) invite.
        const mem = this.store.member(room.id, pid);
        if (mem?.status === 'banned') return this.err(c, 'banned');
        if (mem?.status === 'approved') return this.joinRoom(c, room);
        if (inv.revoked) return this.err(c, 'badInvite');
        if (inv.expires_at < this.now()) return this.err(c, 'inviteExpired');
        if (room.row.locked) return this.err(c, 'tableLocked');
        this.store.setMember(room.id, pid, 'pending');
        c.send({ t: 'pending', table: { id: room.id, name: room.row.name } });
        this.sendMe(pid);
        this.broadcast(room); // host sees the request
        return;
      }
      case 'leaveTable': {
        const room = c.room;
        if (!room) return;
        this.dbg('room-conn-', { conn: c.id.slice(0, 8), player: pid.slice(0, 8), room: room.id, why: 'leaveTable', roomConns: room.conns.size - 1 });
        room.conns.delete(c);
        c.room = null;
        c.send({ t: 'left' });
        return this.broadcast(room);
      }
    }

    const room = c.room;
    if (!room) return this.err(c, 'noTable');
    const mem = this.store.member(room.id, pid);
    if (!mem || mem.status !== 'approved') {
      this.dbg('room-conn-', { conn: c.id.slice(0, 8), player: pid.slice(0, 8), room: room.id, why: 'not an approved member', roomConns: room.conns.size - 1 });
      room.conns.delete(c);
      c.room = null;
      return this.err(c, 'notMember');
    }
    const t = room.table;
    const isHost = pid === room.hostId;
    const hostOnly = () => {
      if (!isHost) this.err(c, 'hostOnly');
      return isHost;
    };
    if (room.sng && this.sngIntercept(c, room, m, pid, me.name)) return;
    switch (m.t) {
      case 'sit': {
        if (t.seatOf(pid) >= 0) return this.err(c, 'alreadySeated');
        const max = Math.min(t.settings.maxSeats, t.pending?.maxSeats ?? 9);
        if (m.seat >= max) return this.err(c, 'badSeat');
        if (t.seats[m.seat]) return this.err(c, 'seatTaken');
        // Room chips: the host-set starting stack, from this room session. Daily chips untouched.
        const buyIn = t.settings.startingStack;
        const seatAcct = room.seatAcct(pid);
        this.store.tx(() => {
          this.wallet.grantRoomChips(room.id, room.session, pid, buyIn, 'sit');
          this.store.addSeat(room.id, m.seat, pid);
        });
        const r = t.sit(pid, me.name, m.seat, this.wallet.balance(seatAcct));
        if (!r.ok) {
          this.cashOut(room, pid);
          return this.err(c, r.error);
        }
        room.timeouts.set(pid, 0);
        this.sendMe(pid);
        this.broadcast(room);
        return this.maybeStart(room);
      }
      case 'stand': {
        const refund = t.stand(pid);
        if (refund) this.cashOut(room, pid);
        this.afterChange(room);
        return;
      }
      case 'rebuy': {
        const i = t.seatOf(pid);
        if (i < 0) return this.err(c, 'notSeated');
        const s = t.seats[i]!;
        if (s.stack > 0) return this.err(c, 'notBusted');
        if (t.hand && !t.hand.isComplete && t.hand.get(i)) return this.err(c, 'inHand');
        const amt = t.settings.startingStack;
        this.wallet.grantRoomChips(room.id, room.session, pid, amt, 'rebuy');
        const r = t.addChips(pid, amt);
        if (!r.ok) return this.err(c, r.error);
        this.sendMe(pid);
        this.broadcast(room);
        return this.maybeStart(room);
      }
      case 'sitOut': {
        const i = t.seatOf(pid);
        if (i < 0) return this.err(c, 'notSeated');
        t.seats[i]!.sittingOut = m.out;
        this.dbg('sit-out', { room: room.id, player: pid.slice(0, 4), out: m.out, reason: 'player request' });
        room.awayReason.delete(pid);
        room.timeouts.set(pid, 0);
        this.broadcast(room);
        return this.maybeStart(room);
      }
      case 'act': {
        if (!t.hand || t.hand.isComplete || m.hand !== t.handNo) return this.err(c, 'staleAction');
        const r = t.act(pid, m.action, m.amount);
        if (!r.ok) return this.err(c, r.error);
        room.timeouts.set(pid, 0);
        room.sngActed = true;
        return this.afterChange(room);
      }
      case 'seed': {
        if (t.seatOf(pid) < 0 || m.commit !== room.nextCommit) return this.err(c, 'badSeed');
        room.clientSeeds.set(pid, { commit: m.commit, seed: m.seed });
        c.send({ t: 'seedOk', commit: m.commit });
        return;
      }
      case 'chat': {
        if (mem.chat_muted) return this.err(c, 'chatMuted');
        const raw = cleanChat(m.text);
        if (!raw) return this.err(c, 'badChat');
        if (!this.chatLimiter.take(pid)) return this.err(c, 'slowDown');
        const text = maskBadWords(raw);
        const ts = this.now();
        const id = this.store.addChat(room.id, pid, me.name, text, ts);
        const item = { id, playerId: pid, name: me.name, text, ts, host: pid === room.hostId };
        for (const rc of room.conns) if (!rc.playerId || !this.blocks(rc.playerId).has(pid)) rc.send({ t: 'chat', item });
        return;
      }
      case 'chatRemove': {
        if (!hostOnly()) return;
        const msg = this.store.chatById(m.id);
        if (!msg || msg.table_id !== room.id) return this.err(c, 'badRequest');
        this.store.removeChat(m.id);
        for (const rc of room.conns) rc.send({ t: 'chatRemoved', id: m.id });
        return;
      }
      case 'report': {
        const msg = this.store.chatById(m.chatId);
        if (!msg || msg.table_id !== room.id) return this.err(c, 'badRequest');
        this.store.addReport(room.id, pid, msg.player_id, msg.id);
        c.send({ t: 'notice', code: 'reported' });
        for (const hc of room.conns) if (hc.playerId === room.hostId) this.sendReview(hc, room);
        return;
      }
      case 'emote': {
        const item = ITEM.get(m.item);
        if (!item || item.slot !== 'emote') return this.err(c, 'badItem');
        if (!this.shop.owns(pid, m.item)) return this.err(c, 'notOwned');
        if (!this.emoteLimiter.take(pid)) return this.err(c, 'slowDown');
        const seat = t.seatOf(pid);
        // Host chat-mute also mutes emotes; players who blocked the sender don't get them.
        if (this.store.member(room.id, pid)?.chat_muted) return this.err(c, 'chatMuted');
        for (const rc of room.conns) if (!rc.playerId || !this.blocks(rc.playerId).has(pid)) rc.send({ t: 'emote', playerId: pid, seat, item: m.item, id: randomUUID() });
        return;
      }
      case 'quickChat': {
        // Fixed phrases only, by id. Same rules as emotes: host chat-mute, per-player rate limit (shared with emotes),
        // and players who blocked the sender don't get it.
        if (!isQuickChatId(m.id)) return this.err(c, 'badQuickChat');
        const seat = t.seatOf(pid);
        if (seat < 0) return this.err(c, 'notSeated');
        // Same order as emotes: the shared limiter token is taken before the host mute check.
        if (!this.emoteLimiter.take(pid)) return this.err(c, 'slowDown');
        if (this.store.member(room.id, pid)?.chat_muted) return this.err(c, 'chatMuted');
        const uid = randomUUID();
        for (const rc of room.conns) if (!rc.playerId || !this.blocks(rc.playerId).has(pid)) rc.send({ t: 'quickChat', playerId: pid, seat, id: m.id, uid });
        return;
      }
      case 'history': {
        const recs = this.store.hands(room.id) as HandRecord[];
        c.send({ t: 'historyText', name: `hands-${room.row.name.replace(/[^A-Za-z0-9]+/g, '-')}.txt`, text: historyText(recs, pid), count: recs.length });
        return;
      }
      case 'review': {
        if (!hostOnly()) return;
        return this.sendReview(c, room);
      }
      case 'settings': {
        if (!hostOnly()) return;
        const v = validateSettings(m.settings);
        if (!v.ok) return this.err(c, v.error);
        const r = t.changeSettings(v.value);
        if (!r.ok) return this.err(c, r.error);
        this.store.saveSettings(room.id, v.value);
        c.send({ t: 'notice', code: t.pending ? 'settingsNextHand' : 'settingsSaved' });
        return this.broadcast(room);
      }
      case 'endSession': {
        if (!hostOnly()) return;
        if (t.hand && !t.hand.isComplete) return this.err(c, 'inHand');
        this.endSession(room);
        for (const pc of room.conns) if (pc.playerId) this.sendMe(pc.playerId);
        return this.broadcast(room);
      }
      case 'run': {
        if (!hostOnly()) return;
        room.running = m.on;
        this.dbg('run', { room: room.id, on: m.on, by: pid.slice(0, 4), conn: c.id.slice(0, 4) });
        this.broadcast(room);
        return this.maybeStart(room);
      }
      case 'lock': {
        if (!hostOnly()) return;
        this.store.setLocked(room.id, m.on);
        room.row.locked = m.on;
        return this.broadcast(room);
      }
      case 'newInvite': {
        if (!hostOnly()) return;
        this.makeInvite(room);
        return this.broadcast(room);
      }
      case 'approve': {
        // Debug-only (POKER_DEBUG_LOG): every approve/deny the server receives, with the target's name and status.
        this.dbg('approve-recv', { conn: c.id.slice(0, 8), by: pid.slice(0, 8), room: room?.id ?? null, target: m.playerId.slice(0, 8), targetName: this.store.player(m.playerId)?.name ?? null, ok: m.ok, status: room ? (this.store.member(room.id, m.playerId)?.status ?? null) : null, at: new Date().toISOString() });
        if (!hostOnly()) return;
        const target = this.store.member(room.id, m.playerId);
        if (!target || target.status !== 'pending') return this.err(c, 'badRequest');
        if (m.ok) this.store.setMember(room.id, m.playerId, 'approved');
        else this.store.removeMember(room.id, m.playerId);
        for (const tc of this.conns)
          if (tc.playerId === m.playerId) tc.send(m.ok ? { t: 'approved', table: { id: room.id, name: room.row.name } } : { t: 'error', code: 'notMember' });
        this.sendMe(m.playerId);
        return this.broadcast(room);
      }
      case 'kick':
      case 'ban': {
        if (!hostOnly()) return;
        if (m.playerId === pid) return this.err(c, 'badRequest');
        const refund = t.stand(m.playerId);
        if (refund) this.cashOut(room, m.playerId);
        if (m.t === 'ban') this.store.setMember(room.id, m.playerId, 'banned');
        else this.store.removeMember(room.id, m.playerId);
        for (const tc of [...room.conns])
          if (tc.playerId === m.playerId) {
            this.dbg('room-conn-', { conn: tc.id.slice(0, 8), player: m.playerId.slice(0, 8), room: room.id, why: m.t, roomConns: room.conns.size - 1 });
            room.conns.delete(tc);
            tc.room = null;
            tc.send({ t: 'kicked', table: { id: room.id, name: room.row.name } });
          }
        this.sendMe(m.playerId);
        this.afterChange(room);
        return;
      }
      case 'chatMute': {
        if (!hostOnly()) return;
        if (!this.store.member(room.id, m.playerId)) return this.err(c, 'badRequest');
        this.store.setChatMuted(room.id, m.playerId, m.on);
        return this.broadcast(room);
      }
    }
  }

  private sendReview(c: Conn, room: Room) {
    const recs = (this.store.hands(room.id, 200) as HandRecord[]).map((r) => ({
      players: r.players.map((p) => ({ id: p.id, ip: p.ip, delta: p.end - p.start })),
    }));
    const seated = room.table.seats.filter(Boolean).map((s) => ({ id: s!.playerId, ip: this.lastIp.get(s!.playerId) ?? null }));
    const names = new Map(this.store.members(room.id).map((m) => [m.player_id, m.name]));
    const flags = fairPlayFlags(recs, seated, room.table.settings.startingStack * 2).map((f) =>
      f.kind === 'sameNetwork' ? { kind: f.kind, a: names.get(f.a) ?? '?', b: names.get(f.b) ?? '?' } : { kind: f.kind, a: names.get(f.from) ?? '?', b: names.get(f.to) ?? '?', chips: f.chips },
    );
    const reports = this.store.reports(room.id).map((r) => ({ id: r.id, reporter: names.get(r.reporter) ?? '?', target: names.get(r.target) ?? '?', text: r.text, ts: r.ts }));
    c.send({ t: 'review', flags, reports });
  }

  private makeInvite(room: Room) {
    const token = randomBytes(16).toString('base64url');
    const code = randomId(8);
    const expiresAt = this.now() + this.opts.inviteHours * 3600000;
    this.store.addInvite(hashToken(token), hashToken(code), room.id, expiresAt);
    room.invite = { token, code, expiresAt };
  }

  /** Leaving a seat resets that player's room chips (they are never carried out). */
  private cashOut(room: Room, playerId: string) {
    this.store.tx(() => {
      this.wallet.resetRoomChips(room.id, room.session, playerId);
      this.store.deleteSeat(room.id, playerId);
    });
    this.sendMe(playerId);
  }

  /** End the room session: every seat's room chips reset, seats cleared, a new session starts. */
  endSession(room: Room) {
    const t = room.table;
    this.store.tx(() => {
      for (const a of this.store.all<{ owner: string }>("SELECT owner FROM accounts WHERE kind = 'seat' AND id LIKE ?", `seat:${room.id}:${room.session}:%`))
        this.wallet.resetRoomChips(room.id, room.session, a.owner);
      this.store.clearSeats(room.id);
      room.session += 1;
      this.store.setSession(room.id, room.session);
    });
    for (let i = 0; i < t.seats.length; i++) t.seats[i] = null;
    room.running = false;
  }

  // ---------- Sit & Go ----------
  /** Sit & Go rules for messages that behave differently from a cash table. Returns true when the message was handled. */
  private sngIntercept(c: Conn, room: Room, m: ClientMsg, pid: string, name: string): boolean {
    const sng = room.sng!;
    const t = room.table;
    switch (m.t) {
      case 'sit': {
        if (sng.status !== 'registering') return this.err(c, 'sngStarted'), true;
        if (t.seatOf(pid) >= 0) return this.err(c, 'alreadySeated'), true;
        if (m.seat >= sng.seats) return this.err(c, 'badSeat'), true;
        if (t.seats[m.seat]) return this.err(c, 'seatTaken'), true;
        if (this.sngActiveFor(pid, room)) return this.err(c, 'sngBusy'), true;
        // Table (session) chips only: the stack comes from this table's session issuer. No daily chips are debited or staked. One transaction: all or nothing.
        this.store.tx(() => {
          this.wallet.grantRoomChips(room.id, room.session, pid, SNG_STACK, 'sit');
          this.store.addSeat(room.id, m.seat, pid);
        });
        t.sit(pid, name, m.seat, SNG_STACK);
        sng.entrants.push({ playerId: pid, name });
        this.store.saveSitgo(room.id, sng);
        room.timeouts.set(pid, 0);
        this.sendMe(pid);
        if (t.seats.filter(Boolean).length >= sng.seats) this.sngStart(room);
        else this.broadcast(room);
        return true;
      }
      case 'stand':
        if (sng.status === 'registering') {
          this.sngUnseat(room, pid);
          this.sendMe(pid);
          this.broadcast(room);
          return true;
        }
        return this.err(c, 'sngNoLeave'), true;
      case 'rebuy':
        return this.err(c, 'sngNoRebuy'), true;
      case 'sitOut':
      case 'settings':
      case 'run':
        if (pid !== room.hostId && m.t !== 'sitOut') return this.err(c, 'hostOnly'), true;
        return this.err(c, 'sngFixed'), true;
      case 'endSession':
        if (pid !== room.hostId) return this.err(c, 'hostOnly'), true;
        if (sng.status !== 'registering') return this.err(c, 'sngFixed'), true;
        this.sngCancel(room);
        return true;
      case 'kick':
      case 'ban': {
        if (pid !== room.hostId) return this.err(c, 'hostOnly'), true;
        if (t.seatOf(m.playerId) < 0) return false;
        if (sng.status !== 'registering') return this.err(c, 'sngFixed'), true;
        this.sngUnseat(room, m.playerId); // seat given up; the normal kick/ban handling continues
        return false;
      }
    }
    return false;
  }

  /** A player who is in a Sit & Go that has not finished (registering, or running and not yet busted). */
  private sngActiveFor(pid: string, except: Room): boolean {
    for (const r of this.rooms.values()) {
      if (r === except || !r.sng) continue;
      if ((r.sng.status === 'registering' || r.sng.status === 'running') && r.sng.entrants.some((e) => e.playerId === pid) && !r.sng.finish.some((f) => f.playerId === pid)) return true;
    }
    return false;
  }

  /** Before the start only: the seat is given up and its table chips go back to the session issuer. No daily chips move. */
  private sngUnseat(room: Room, playerId: string) {
    const sng = room.sng!;
    if (sng.status !== 'registering' || room.table.seatOf(playerId) < 0) return;
    this.store.tx(() => {
      this.wallet.resetRoomChips(room.id, room.session, playerId);
      this.store.deleteSeat(room.id, playerId);
    });
    room.table.stand(playerId);
    sng.entrants = sng.entrants.filter((e) => e.playerId !== playerId);
    this.store.saveSitgo(room.id, sng);
  }

  /** Host cancels before the start: every seat is given up. */
  private sngCancel(room: Room) {
    const sng = room.sng!;
    for (const e of [...sng.entrants]) this.sngUnseat(room, e.playerId);
    sng.status = 'cancelled';
    this.store.saveSitgo(room.id, sng);
    for (const e of this.conns) if (e.playerId && room.conns.has(e)) this.sendMe(e.playerId);
    this.broadcast(room);
  }

  /** After a server restart no Sit & Go can continue (table chips are not saved): it is closed as cancelled and every table-chip seat
   *  account goes back to its session issuer. Daily chips are never touched. A finished or cancelled tournament has nothing left to do (its
   *  result and the table-chip reset were saved in one transaction). Escrow accounts left by builds from before the table-chips-only change are only logged, never credited to anyone. */
  private recoverSitGos() {
    for (const { tableId, state } of this.store.activeSitgos()) {
      try {
        this.store.tx(() => {
          this.resetAllSeats(tableId);
          this.store.clearSeats(tableId);
          state.status = 'cancelled';
          this.store.saveSitgo(tableId, state);
        });
      } catch (e) {
        // Fail closed: nothing moved (the transaction rolled back); the table stays as it is for a person to look at.
        this.opts.log('sit and go recovery refused', tableId, e);
      }
    }
    for (const a of this.store.all<{ id: string; balance: number }>("SELECT id, balance FROM accounts WHERE id LIKE ? AND balance <> 0", LEGACY_ESCROW_PREFIX + '%'))
      this.opts.log('sit and go: old escrow account left untouched (no daily chips are moved by this build)', a.id, a.balance);
  }

  /** Every room-chip seat account of a table (any session) back to its issuer. */
  private resetAllSeats(tableId: string) {
    for (const a of this.store.all<{ id: string; owner: string }>("SELECT id, owner FROM accounts WHERE kind = 'seat' AND id LIKE ?", `seat:${tableId}:%`)) {
      const sess = Number(a.id.split(':')[2]);
      if (this.wallet.balance(a.id) > 0) this.wallet.resetRoomChips(tableId, sess, a.owner);
    }
  }

  private sngStart(room: Room) {
    const sng = room.sng!;
    sng.status = 'running';
    sng.startedAt = this.now();
    sng.levelEndsAt = this.now() + this.opts.sngLevelMs;
    this.store.saveSitgo(room.id, sng);
    room.running = true;
    this.sngArmLevelTimer(room);
    for (const e of sng.entrants) this.sendMe(e.playerId);
    this.broadcast(room);
    this.maybeStart(room, false, 'sit and go full');
  }

  private sngArmLevelTimer(room: Room) {
    if (room.levelTimer) clearTimeout(room.levelTimer);
    room.levelTimer = null;
    const sng = room.sng;
    if (!sng || sng.status !== 'running') return;
    room.levelTimer = setTimeout(() => this.sngLevelUp(room), Math.max(1, sng.levelEndsAt - this.now()));
  }

  /** Next blind level (server clock). New blinds apply from the next hand; the last level repeats. Public so tests can step it. */
  sngLevelUp(room: Room) {
    const sng = room.sng;
    if (!sng || sng.status !== 'running') return;
    if (sng.level < SNG_LEVELS.length - 1) {
      sng.level += 1;
      const L = SNG_LEVELS[sng.level];
      const next = { ...(room.table.pending ?? room.table.settings), smallBlind: L.sb, bigBlind: L.bb };
      room.table.changeSettings(next);
      this.store.saveSettings(room.id, next);
    }
    if (sng.level === SNG_LEVELS.length - 1 && !sng.endsAt) sng.endsAt = this.now() + SNG_OVERTIME_LEVELS * this.opts.sngLevelMs;
    sng.levelEndsAt = this.now() + this.opts.sngLevelMs;
    this.store.saveSitgo(room.id, sng);
    this.sngArmLevelTimer(room);
    this.broadcast(room);
  }

  /** After each hand: players at 0 chips are out (places recorded); one player left ends the tournament. Two end rules
   *  stop a Sit & Go that would otherwise never end (SITGO-SPEC SNG-F8 / SNG-F9):
   *  - SNG_IDLE_HANDS hands in a row with no player acting themselves: cancelled;
   *  - the last level has run SNG_OVERTIME_LEVELS level lengths: places by table-chip count.
   *  The end is saved and the table chips are reset in ONE database transaction: either all of it happens or none of it (then a restart
   *  closes the tournament as cancelled). Only table (SESSION) chips are involved: no daily chip balance is read, debited or credited. */
  private sngAfterHand(room: Room) {
    const cur = room.sng!;
    if (cur.status !== 'running') return;
    const sng: SngState = structuredClone(cur);
    const t = room.table;
    const rec = room.lastRecord!;
    const aliveSeats = t.seats.flatMap((s, seat) => (s && s.stack > 0 ? [{ playerId: s.playerId, stack: s.stack, seat }] : []));
    const alive = aliveSeats.length;
    const busted: { playerId: string; start: number; seat: number }[] = [];
    for (const [seat, pid] of room.lastHandIds) {
      const s = t.seats[seat];
      if (s && s.playerId === pid && s.stack === 0 && !sng.finish.some((f) => f.playerId === pid)) busted.push({ playerId: pid, start: rec.players.find((p) => p.seat === seat)!.start, seat });
    }
    const name = (pid: string) => sng.entrants.find((e) => e.playerId === pid)?.name ?? '?';
    for (const p of assignPlaces(alive + busted.length, busted)) sng.finish.push({ playerId: p.playerId, name: name(p.playerId), place: p.place });
    sng.idleHands = room.sngActed ? 0 : (sng.idleHands ?? 0) + 1;
    const overtimeOver = typeof sng.endsAt === 'number' && sng.endsAt > 0 && this.now() >= sng.endsAt;
    const end: SngState['endReason'] | null = alive <= 1 ? 'lastPlayer' : sng.idleHands >= SNG_IDLE_HANDS ? 'idle' : overtimeOver ? 'timeCap' : null;
    if (!end) {
      room.sng = sng;
      this.store.saveSitgo(room.id, sng);
      return;
    }
    if (end === 'idle') return this.sngCancelRunning(room, sng);
    // Places for the players still in: the last one standing is 1st; at the overtime cap, by chip count.
    for (const p of rankByChips(aliveSeats)) sng.finish.push({ playerId: p.playerId, name: name(p.playerId), place: p.place });
    sng.status = 'finished';
    sng.endReason = end;
    try {
      this.store.tx(() => {
        this.store.saveSitgo(room.id, sng);
        this.sngSettleState(room.id, room.session, sng, () => {
          for (const e of sng.entrants) this.wallet.resetRoomChips(room.id, room.session, e.playerId);
        });
        this.store.clearSeats(room.id);
      });
    } catch (e) {
      // Nothing was saved (one transaction). Stop dealing; the saved state is still 'running', so the next server
      // start closes it as cancelled (SNG-E6). Fail closed: the result is only ever recorded once and complete.
      this.opts.log('sit and go finish failed', room.id, e);
      this.sngPause(room, 'finish');
      return;
    }
    room.sng = sng;
    this.sngStop(room);
    for (const e of sng.entrants) this.sendMe(e.playerId);
  }

  /** Cancel a running Sit & Go (SNG-F8, nobody plays): session chips reset, state saved, all in one transaction. No daily chips move. */
  private sngCancelRunning(room: Room, sng: SngState) {
    sng.status = 'cancelled';
    sng.endReason = 'idle';
    try {
      this.store.tx(() => {
        for (const e of sng.entrants) this.wallet.resetRoomChips(room.id, room.session, e.playerId);
        this.store.clearSeats(room.id);
        this.store.saveSitgo(room.id, sng);
      });
    } catch (e) {
      this.opts.log('sit and go idle cancel failed', room.id, e);
      this.sngPause(room, 'cancel');
      return;
    }
    room.sng = sng;
    this.sngStop(room);
    for (const e of sng.entrants) this.sendMe(e.playerId);
  }

  /** The end of a Sit & Go failed (rolled back, nothing saved): stop dealing, log it, and tell every entrant (and anyone watching)
   *  that the tournament is paused. Daily chips were never involved. The next server start closes it as cancelled. */
  private sngPause(room: Room, what: 'finish' | 'cancel') {
    this.sngStop(room);
    room.sngPaused = true;
    this.opts.log('sit and go paused', room.id, { what, entrants: room.sng?.entrants.length ?? 0, note: 'no daily chips involved; the next server start closes it as cancelled' });
    const ids = new Set((room.sng?.entrants ?? []).map((e) => e.playerId));
    for (const c of this.conns) if (c.playerId && (ids.has(c.playerId) || room.conns.has(c))) c.send({ t: 'notice', code: 'sngPaused' });
    this.broadcast(room);
  }

  private sngStop(room: Room) {
    if (room.levelTimer) clearTimeout(room.levelTimer);
    room.levelTimer = null;
    room.running = false;
  }

  /** Records the result of a finished Sit & Go and resets its table chips. Public so tests can try to repeat it (a repeat is harmless: the
   *  reset is idempotent and there is nothing to pay). */
  sngSettle(room: Room) {
    const sng = room.sng;
    if (!sng) throw new WalletError('notFinished');
    this.store.tx(() => {
      this.sngSettleState(room.id, room.session, sng, () => {
        for (const e of sng.entrants) this.wallet.resetRoomChips(room.id, room.session, e.playerId);
      });
      this.store.clearSeats(room.id);
    });
  }

  /** Checks a finished state. Fails closed on any odd state: not finished, finishers and entrants not the same set, places not exactly 1..N,
   *  a finisher who is not an entrant of THIS tournament (Paul r1 hardening). Nothing is recorded unless the whole result is sound. */
  private sngCheckFinish(sng: SngState) {
    if (sng.status !== 'finished' || !Array.isArray(sng.finish) || !Array.isArray(sng.entrants) || sng.finish.length !== sng.entrants.length) throw new WalletError('notFinished');
    const places = sng.finish.map((f) => f.place).sort((x, y) => x - y);
    if (places.some((p, i) => p !== i + 1) || new Set(sng.finish.map((f) => f.playerId)).size !== sng.finish.length) throw new WalletError('badPlaces');
    const entrantIds = new Set(sng.entrants.map((e) => e.playerId));
    if (entrantIds.size !== sng.entrants.length || sng.finish.some((f) => typeof f.playerId !== 'string' || !entrantIds.has(f.playerId))) throw new WalletError('badPlaces');
  }

  /** The end of a finished Sit & Go (call inside a transaction): validate, reset the table chips (SESSION only), save, and record the
   *  cosmetic awards (profile badges: trophy for 1st, badges for 2nd/3rd; no chips, no value, no ledger rows; idempotent). */
  private sngSettleState(tableId: string, session: number, sng: SngState, resetSeats: () => void) {
    this.sngCheckFinish(sng);
    resetSeats();
    this.store.saveSitgo(tableId, sng);
    const at = this.now();
    for (const f of sng.finish) {
      const a = awardFor(f.place, sng.entrants.length);
      if (a) this.store.addAward(f.playerId, tableId, session, a, at);
    }
  }

  /** Before the next deal: out players leave the table; after the finish the table is emptied (the standings stay in the state). */
  private sngBeforeDeal(room: Room) {
    const sng = room.sng!;
    const t = room.table;
    let changed = false;
    t.seats.forEach((s, i) => {
      if (s && (s.stack === 0 || sng.status !== 'running')) {
        if (sng.status === 'running') this.store.deleteSeat(room.id, s.playerId);
        t.seats[i] = null;
        changed = true;
      }
    });
    if (changed) this.broadcast(room);
  }

  loadRoom(id: string): Room | null {
    const existing = this.rooms.get(id);
    if (existing) return existing;
    const row = this.store.table(id);
    if (!row) return null;
    const room = new Room(row, this);
    room.session = row.session ?? 1;
    room.sng = this.store.sitgo(id) ?? null;
    // Server restart mid-session: the old session ends (room chips reset, nothing to daily).
    this.endSession(room);
    room.table.handNo = this.store.lastHandNo(id);
    const last = this.store.hands(id, 1)[0] as HandRecord | undefined;
    if (last) room.lastRecord = last;
    this.rooms.set(id, room);
    return room;
  }

  private sendChatHistory(c: Conn, room: Room) {
    const blocked = c.playerId ? this.blocks(c.playerId) : new Set<string>();
    c.send({
      t: 'chatHistory',
      items: this.store.recentChat(room.id).filter((r) => !blocked.has(r.player_id)).map((r) => ({ id: r.id, playerId: r.player_id, name: r.name, text: r.text, ts: r.ts, host: r.player_id === room.hostId })),
    });
  }

  private joinRoom(c: Conn, room: Room) {
    if (c.room && c.room !== room) {
      const old = c.room;
      this.dbg('room-conn-', { conn: c.id.slice(0, 8), player: c.playerId?.slice(0, 8) ?? null, room: old.id, why: 'moved to another table', roomConns: old.conns.size - 1 });
      old.conns.delete(c);
      this.broadcast(old);
    }
    c.room = room;
    room.conns.add(c);
    this.dbg('room-conn+', { conn: c.id.slice(0, 8), player: c.playerId?.slice(0, 8) ?? null, room: room.id, roomConns: room.conns.size });
    this.sendChatHistory(c, room);
    if (c.playerId) c.send({ t: 'blocks', ids: [...this.blocks(c.playerId)] });
    this.broadcast(room);
  }

  broadcast(room: Room) {
    const now = this.now();
    for (const c of room.conns) c.send({ t: 'table', table: buildView(room, c.playerId, now) });
  }

  /** Called after anything that may change hand state. */
  private afterChange(room: Room) {
    const t = room.table;
    const h = t.hand;
    if (h && !h.isComplete) {
      if (h.pendingRunout) {
        if (room.turnTimer) clearTimeout(room.turnTimer);
        room.turnTimer = null;
        room.turnDeadline = 0;
        this.updateOdds(room);
        if (!room.runoutTimer)
          room.runoutTimer = setTimeout(() => {
            room.runoutTimer = null;
            if (t.hand && t.hand.pendingRunout) t.hand.stepRunout();
            this.afterChange(room);
          }, this.opts.runoutMs);
      } else this.armTurnTimer(room);
    }
    if (h && h.isComplete && t.handIds.size > 0) this.onHandComplete(room);
    this.broadcast(room);
    if (!h || h.isComplete) this.maybeStart(room, false, 'afterChange (no live hand)');
  }

  /** E2E hook only (main.ts serves it under POKER_TEST_HOOKS): set the first seats' stacks between hands.
   *  Each seat's room-chip ledger account is moved to the same amount through the room issuer, so the
   *  ledger keeps equal to the table stack and the next settlement cannot underflow (gate 50096074064:
   *  setting only the table stack made settleHand throw insufficientChips and killed the server). */
  setSeatStacksForTest(room: Room, stacks: number[]): boolean {
    const t = room.table;
    if (room.sng || (t.hand && !t.hand.isComplete)) return false;
    if (!stacks.every((n) => Number.isSafeInteger(n) && n > 0)) return false;
    this.store.tx(() => {
      stacks.forEach((n, i) => {
        const s = t.seats[i];
        if (!s) return;
        const acct = room.seatAcct(s.playerId);
        const delta = n - this.wallet.balance(acct);
        if (delta > 0) this.wallet.grantRoomChips(room.id, room.session, s.playerId, delta, 'rebuy');
        else if (delta < 0) this.wallet.transfer('roomReset', 'room chips reset', 'system', room.id, acct, roomIssuerId(room.id, room.session), -delta);
        s.stack = n;
      });
    });
    this.broadcast(room);
    return true;
  }

  private updateOdds(room: Room) {
    const h = room.table.hand!;
    if (room.oddsBoard === h.board.length) return;
    room.oddsBoard = h.board.length;
    try {
      room.odds = allInOdds(h.alive.map((p) => ({ seat: p.seat, hole: p.hole })), h.board, room.table.handNo * 7919 + h.board.length);
    } catch (e) {
      room.odds = null;
      this.opts.log('odds error', e);
    }
  }

  private onHandComplete(room: Room) {
    const t = room.table;
    const h = t.hand!;
    if (room.turnTimer) clearTimeout(room.turnTimer);
    room.turnTimer = null;
    room.turnDeadline = 0;
    room.lastHandIds = new Map(t.handIds);
    const rec = room.current!.record;
    const entries = [...t.handIds].map(([seat, pid]) => {
      const p = rec.players.find((x) => x.seat === seat)!;
      p.end = h.get(seat)!.stack;
      return { account: room.seatAcct(pid), delta: p.end - p.start };
    });
    const refunds = t.finishHand();
    rec.endedAt = this.now();
    rec.board = h.board.map(cardToString);
    rec.actions = h.actions.map((a) => ({ ...a }));
    rec.shown = Object.keys(h.result!.shown).map(Number);
    rec.pots = h.result!.pots.map((p) => ({ amount: p.amount, winners: p.winners, handKey: p.handKey, uncalled: p.uncalled }));
    this.store.tx(() => {
      const moved = entries.filter((e) => e.delta !== 0);
      if (moved.length) this.wallet.settleHand(room.id, `${room.id}#${rec.handNo}`, [...room.lastHandIds.values()], moved);
      this.store.saveHand(room.id, rec.handNo, rec);
    });
    room.lastRecord = rec;
    room.current = null;
    room.odds = null;
    room.oddsBoard = -1;
    for (const r of refunds) this.cashOut(room, r.playerId);
    if (room.sng) this.sngAfterHand(room);
    if (room.nextTimer) clearTimeout(room.nextTimer);
    room.nextTimer = setTimeout(() => {
      room.nextTimer = null;
      if (room.sng) this.sngBeforeDeal(room);
      this.maybeStart(room, true, 'result timer');
    }, this.opts.resultMs);
  }

  private maybeStart(room: Room, now = false, why = '') {
    const t = room.table;
    // Players who have been offline past the grace period are marked away and not dealt in.
    for (const s of t.seats)
      if (s && !s.sittingOut && !room.sng) {
        const since = this.offlineSince.get(s.playerId);
        if (since !== undefined && this.now() - since >= this.opts.graceMs) {
          s.sittingOut = true;
          room.awayReason.set(s.playerId, 'disconnect');
        }
      }
    if (!room.running || !t.canStart()) {
      if (this.opts.debug) this.dbg('hand-start', { room: room.id, why: why || this.curMsg, now, decision: 'no', reason: this.noStartReason(room) });
      return;
    }
    if (room.nextTimer && !now) {
      this.dbg('hand-start', { room: room.id, why: why || this.curMsg, now, decision: 'wait', reason: 'start timer already pending' });
      return;
    }
    if (!now) {
      if (this.opts.debug) this.dbg('hand-start', { room: room.id, why: why || this.curMsg, now, decision: 'arm', reason: `start in ${this.opts.startMs}ms`, ...this.seatSummary(room) });
      room.nextTimer = setTimeout(() => {
        room.nextTimer = null;
        this.maybeStart(room, true, 'start timer');
      }, this.opts.startMs);
      return;
    }
    const handNo = t.handNo + 1;
    const seed = room.nextSeed;
    const commit = room.nextCommit;
    if (this.opts.debug) this.dbg('hand-start', { room: room.id, why: why || this.curMsg, now, decision: 'start', handNo, commit: commit.slice(0, 12), seedId: createHash('sha256').update(seed).digest('hex').slice(0, 8), ...this.seatSummary(room) });
    const el = t.eligibleSeats();
    const clientSeeds = el
      .map((seat) => ({ seat, cs: room.clientSeeds.get(t.seats[seat]!.playerId) }))
      .filter((x) => x.cs && x.cs.commit === commit)
      .map((x) => ({ seat: x.seat, seed: x.cs!.seed }));
    const deck = deckFor(seed, room.id, handNo, clientSeeds);
    const startStacks = new Map(el.map((i) => [i, t.seats[i]!.stack]));
    const r = t.startHand(deck);
    if (!r.ok) {
      this.dbg('hand-start', { room: room.id, why: why || this.curMsg, now, decision: 'no', reason: 'startHand failed: ' + r.error });
      return;
    }
    if (t.handNo !== handNo) throw new Error('hand number drift');
    room.sngActed = false;
    const h = t.hand!;
    room.nextSeed = newServerSeed();
    room.nextCommit = commitOf(room.nextSeed);
    room.clientSeeds.clear();
    const holes: Record<number, string[]> = {};
    for (const p of h.players) holes[p.seat] = p.hole.map(cardToString);
    room.current = {
      record: {
        table: room.id,
        tableName: room.row.name,
        handNo,
        startedAt: this.now(),
        endedAt: 0,
        smallBlind: h.smallBlind,
        bigBlind: h.bigBlind,
        button: h.button,
        players: h.players.map((p) => {
          const s = t.seats[p.seat]!;
          return { seat: p.seat, id: s.playerId, name: s.name, ip: this.lastIp.get(s.playerId) ?? '', start: startStacks.get(p.seat)!, end: 0 };
        }),
        dealOrder: h.orderFrom(h.button).map((p) => p.seat),
        holes,
        shown: [],
        board: [],
        actions: [],
        pots: [],
        fairness: { commit, serverSeed: seed, clientSeeds, ...positionCommitments(deck) },
      },
    };
    this.afterChange(room);
  }

  private armTurnTimer(room: Room) {
    const t = room.table;
    const h = t.hand!;
    const key = `${t.handNo}|${h.street}|${h.toAct}|${h.currentBet}|${h.potTotal}`;
    if (room.turnTimer && room.timerKey === key) return;
    if (room.turnTimer) clearTimeout(room.turnTimer);
    room.timerKey = key;
    const now = this.now();
    room.turnFullDeadline = now + t.settings.turnSeconds * 1000;
    room.turnDeadline = this.sngTurnDeadline(room) ?? room.turnFullDeadline;
    room.turnTimer = setTimeout(() => this.fireTimeout(room, key), Math.max(0, room.turnDeadline - now));
  }

  /** Sit & Go only: the deadline for the player to act. Away (disconnected) players are played for SNG_AWAY_ACT_MS after
   *  their reconnect grace ends, or at the normal deadline if that is sooner; connected players get the normal deadline.
   *  Returns null for cash tables (their timer is unchanged). */
  private sngTurnDeadline(room: Room): number | null {
    const t = room.table;
    const h = t.hand;
    if (!room.sng || room.sng.status !== 'running' || !h || h.isComplete || h.toAct == null) return null;
    const seat = t.seats[h.toAct];
    if (!seat) return null;
    const since = this.offlineSince.get(seat.playerId);
    if (since === undefined) return room.turnFullDeadline;
    return Math.min(room.turnFullDeadline, Math.max(this.now(), since + this.opts.graceMs) + this.opts.sngAwayActMs);
  }

  /** A player went away or came back: re-time a live Sit & Go turn of theirs. Going away can only shorten the timer;
   *  coming back can only lengthen it again (up to the normal deadline), never cut it. */
  private sngRetimeFor(playerId: string, away: boolean) {
    for (const room of this.rooms.values()) {
      const h = room.table.hand;
      if (!room.sng || room.sng.status !== 'running' || !room.turnTimer || !h || h.isComplete || h.pendingRunout || h.toAct == null) continue;
      if (room.table.seats[h.toAct]?.playerId !== playerId) continue;
      const d = this.sngTurnDeadline(room);
      if (d === null || (away ? d >= room.turnDeadline : d <= room.turnDeadline)) continue;
      clearTimeout(room.turnTimer);
      const key = room.timerKey;
      room.turnDeadline = d;
      room.turnTimer = setTimeout(() => this.fireTimeout(room, key), Math.max(0, d - this.now()));
      this.dbg('sng-retime', { room: room.id, player: playerId.slice(0, 4), inMs: d - this.now() });
      this.broadcast(room);
    }
  }

  private fireTimeout(room: Room, key: string, force = false) {
    room.turnTimer = null;
    const t = room.table;
    const h = t.hand;
    if (!h || h.isComplete || h.pendingRunout || room.timerKey !== key) return;
    const s = t.seats[h.toAct!];
    if (s && !force) {
      // Reconnect grace: a disconnected player gets extra time before we act for them.
      const since = this.offlineSince.get(s.playerId);
      if (since !== undefined) {
        const graceEnd = since + this.opts.graceMs;
        if (this.now() < graceEnd) {
          room.turnDeadline = graceEnd;
          room.turnTimer = setTimeout(() => this.fireTimeout(room, key), graceEnd - this.now());
          this.broadcast(room);
          return;
        }
      }
    }
    this.dbg('turn-timeout', { room: room.id, handNo: t.handNo, seat: h.toAct, player: s?.playerId.slice(0, 4) ?? null, force, offline: s ? this.offlineSince.has(s.playerId) : null, missedBefore: s ? room.timeouts.get(s.playerId) ?? 0 : null });
    h.timeout();
    const last = h.actions[h.actions.length - 1] as any;
    if (last) last.timeout = true;
    if (room.current) room.current.record.actions = h.actions.map((a) => ({ ...a }));
    if (s) {
      if (this.offlineSince.has(s.playerId)) {
        if (!room.sng) s.sittingOut = true; // Sit & Go: stays dealt in (blinds keep running), only marked away
        room.awayReason.set(s.playerId, 'disconnect');
      } else {
        const n = (room.timeouts.get(s.playerId) ?? 0) + 1;
        room.timeouts.set(s.playerId, n);
        if (n >= 2 && !room.sng) {
          s.sittingOut = true; // missed two turns in a row: sit out until "I'm back"
          this.dbg('sit-out', { room: room.id, player: s.playerId.slice(0, 4), reason: 'missed two turns' });
          room.awayReason.set(s.playerId, 'timeouts');
        }
      }
    }
    this.afterChange(room);
  }

  /** Test hook: make the current turn timer expire now (skips grace when force). */
  expireTurn(room: Room, force = false) {
    if (!room.turnTimer) return false;
    clearTimeout(room.turnTimer);
    this.fireTimeout(room, room.timerKey, force);
    return true;
  }

  shutdown() {
    for (const r of this.rooms.values()) {
      if (r.turnTimer) clearTimeout(r.turnTimer);
      if (r.nextTimer) clearTimeout(r.nextTimer);
      if (r.runoutTimer) clearTimeout(r.runoutTimer);
      if (r.levelTimer) clearTimeout(r.levelTimer);
    }
  }
}
