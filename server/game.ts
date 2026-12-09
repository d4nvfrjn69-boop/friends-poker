// Authoritative game server: rooms, sessions, timers. Transport-agnostic (see main.ts).
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { Table } from './engine/table.ts';
import { shuffledDeck } from './engine/cards.ts';
import { validateSettings, DEFAULT_SETTINGS, TableSettings } from './engine/settings.ts';
import { Store, PlayerRow } from './db.ts';
import { claimDaily, canClaim, dayKey } from './daily.ts';
import { parseClientMsg, cleanName, cleanChat, ClientMsg } from './validate.ts';
import { Bucket, KeyedLimiter } from './ratelimit.ts';
import { buildView } from './view.ts';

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
  log?: (...a: unknown[]) => void;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

export class Room {
  table: Table;
  conns = new Set<Conn>();
  running = false;
  turnDeadline = 0;
  turnTimer: NodeJS.Timeout | null = null;
  timerKey = '';
  nextTimer: NodeJS.Timeout | null = null;
  lastHandIds = new Map<number, string>();
  timeouts = new Map<string, number>();
  constructor(public code: string, public hostId: string, settings: TableSettings, private gs: GameServer) {
    this.table = new Table(settings);
  }
  isConnected(playerId: string): boolean {
    return this.gs.isOnline(playerId);
  }
  watcherCount(): number {
    const ids = new Set([...this.conns].map((c) => c.playerId));
    for (const s of this.table.seats) if (s) ids.delete(s.playerId);
    return ids.size;
  }
}

export class GameServer {
  rooms = new Map<string, Room>();
  conns = new Set<Conn>();
  private now: () => number;
  private opts: Required<Omit<GameOptions, 'dayOffset'>> & { dayOffset: () => number };
  private signupLimiter = new KeyedLimiter(10, 10 / 600);
  private helloLimiter = new KeyedLimiter(20, 20 / 60);
  private chatLimiter: KeyedLimiter;
  private createLimiter = new KeyedLimiter(10, 10 / 600);

  constructor(public store: Store, opts: GameOptions = {}) {
    this.now = opts.now ?? Date.now;
    this.opts = {
      now: this.now,
      dayOffset: opts.dayOffset ?? (() => 0),
      timeZone: opts.timeZone ?? 'America/Los_Angeles',
      resultMs: opts.resultMs ?? 4500,
      startMs: opts.startMs ?? 1500,
      log: opts.log ?? (() => {}),
    };
    this.chatLimiter = new KeyedLimiter(5, 0.5, this.now);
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
    const c: Conn = { id: randomUUID(), ip, send, close, playerId: null, room: null, bucket: new Bucket(30, 15, this.now) };
    this.conns.add(c);
    return c;
  }

  disconnect(c: Conn) {
    this.conns.delete(c);
    const room = c.room;
    if (room) {
      room.conns.delete(c);
      this.broadcast(room);
    }
  }

  receive(c: Conn, raw: string) {
    if (!c.bucket.take()) return this.err(c, 'slowDown');
    const m = parseClientMsg(raw);
    if (!m) return this.err(c, 'badRequest');
    try {
      this.handle(c, m);
    } catch (e) {
      this.opts.log('handler error', e);
      this.err(c, 'serverError');
    }
  }

  private err(c: Conn, code: string) {
    c.send({ t: 'error', code });
  }

  private meMsg(p: PlayerRow) {
    return {
      t: 'me',
      me: { id: p.id, name: p.name, chips: p.chips, canClaim: canClaim(p.last_daily, this.today()), tables: this.store.tablesFor(p.id) },
    };
  }

  sendMe(playerId: string) {
    const p = this.store.player(playerId);
    if (!p) return;
    const msg = this.meMsg(p);
    for (const c of this.conns) if (c.playerId === playerId) c.send(msg);
  }

  private handle(c: Conn, m: ClientMsg) {
    if (m.t === 'ping') return c.send({ t: 'pong' });
    if (m.t === 'hello') {
      if (!this.helloLimiter.take(c.ip)) return this.err(c, 'slowDown');
      const p = this.store.playerByTokenHash(hashToken(m.token));
      if (!p) return this.err(c, 'badSession');
      c.playerId = p.id;
      c.send(this.meMsg(p));
      return;
    }
    if (m.t === 'signup') {
      const name = cleanName(m.name);
      if (!name) return this.err(c, 'badName');
      if (!this.signupLimiter.take(c.ip)) return this.err(c, 'slowDown');
      const token = randomBytes(32).toString('base64url');
      const p = this.store.createPlayer(randomUUID(), name, hashToken(token));
      c.playerId = p.id;
      c.send({ t: 'session', token });
      c.send(this.meMsg(p));
      return;
    }
    if (!c.playerId) return this.err(c, 'signInFirst');
    const pid = c.playerId;
    const me = this.store.player(pid);
    if (!me) return this.err(c, 'badSession');

    switch (m.t) {
      case 'rename': {
        const name = cleanName(m.name);
        if (!name) return this.err(c, 'badName');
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
      case 'claimDaily': {
        const r = claimDaily(this.store, pid, this.today());
        if (!r.ok) return this.err(c, r.error);
        c.send({ t: 'notice', code: 'dailyClaimed', amount: r.amount });
        return this.sendMe(pid);
      }
      case 'createTable': {
        const v = validateSettings(m.settings ?? DEFAULT_SETTINGS);
        if (!v.ok) return this.err(c, v.error);
        if (!this.createLimiter.take(pid)) return this.err(c, 'slowDown');
        let code = '';
        for (let tries = 0; tries < 20; tries++) {
          code = Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
          if (!this.store.table(code)) break;
        }
        this.store.createTable(code, pid, v.value);
        const room = this.loadRoom(code)!;
        this.joinRoom(c, room);
        return this.sendMe(pid);
      }
      case 'joinTable': {
        const room = this.loadRoom(m.code);
        if (!room) return this.err(c, 'noTable');
        return this.joinRoom(c, room);
      }
      case 'leaveTable': {
        const room = c.room;
        if (!room) return;
        room.conns.delete(c);
        c.room = null;
        c.send({ t: 'left' });
        return this.broadcast(room);
      }
    }

    const room = c.room;
    if (!room) return this.err(c, 'noTable');
    const t = room.table;
    switch (m.t) {
      case 'sit': {
        const buyIn = Math.min(t.settings.startingStack, me.chips);
        if (buyIn < t.settings.bigBlind) return this.err(c, 'notEnoughChips');
        if (t.seatOf(pid) >= 0) return this.err(c, 'alreadySeated');
        const r = t.sit(pid, me.name, m.seat, buyIn);
        if (!r.ok) return this.err(c, r.error);
        try {
          this.store.tx(() => {
            this.store.addChips(pid, -buyIn);
            this.store.upsertSeat(room.code, m.seat, pid, buyIn);
          });
        } catch {
          t.seats[m.seat] = null;
          return this.err(c, 'notEnoughChips');
        }
        room.timeouts.set(pid, 0);
        this.sendMe(pid);
        this.broadcast(room);
        return this.maybeStart(room);
      }
      case 'stand': {
        const refund = t.stand(pid);
        if (refund) this.refund(room, refund.playerId, refund.chips);
        this.afterChange(room);
        return;
      }
      case 'rebuy': {
        const i = t.seatOf(pid);
        if (i < 0) return this.err(c, 'notSeated');
        const s = t.seats[i]!;
        if (s.stack > 0) return this.err(c, 'notBusted');
        const amt = Math.min(t.settings.startingStack, me.chips);
        if (amt < t.settings.bigBlind) return this.err(c, 'notEnoughChips');
        const r = t.addChips(pid, amt);
        if (!r.ok) return this.err(c, r.error);
        this.store.tx(() => {
          this.store.addChips(pid, -amt);
          this.store.upsertSeat(room.code, i, pid, s.stack);
        });
        this.sendMe(pid);
        this.broadcast(room);
        return this.maybeStart(room);
      }
      case 'sitOut': {
        const i = t.seatOf(pid);
        if (i < 0) return this.err(c, 'notSeated');
        t.seats[i]!.sittingOut = m.out;
        room.timeouts.set(pid, 0);
        this.broadcast(room);
        return this.maybeStart(room);
      }
      case 'act': {
        if (!t.hand || t.hand.isComplete || m.hand !== t.handNo) return this.err(c, 'staleAction');
        const r = t.act(pid, m.action, m.amount);
        if (!r.ok) return this.err(c, r.error);
        room.timeouts.set(pid, 0);
        return this.afterChange(room);
      }
      case 'chat': {
        const text = cleanChat(m.text);
        if (!text) return this.err(c, 'badChat');
        if (!this.chatLimiter.take(pid)) return this.err(c, 'slowDown');
        const ts = this.now();
        const id = this.store.addChat(room.code, pid, me.name, text, ts);
        const item = { id, playerId: pid, name: me.name, text, ts };
        for (const rc of room.conns) rc.send({ t: 'chat', item });
        return;
      }
      case 'settings': {
        if (pid !== room.hostId) return this.err(c, 'hostOnly');
        const v = validateSettings(m.settings);
        if (!v.ok) return this.err(c, v.error);
        const r = t.changeSettings(v.value);
        if (!r.ok) return this.err(c, r.error);
        this.store.saveSettings(room.code, v.value);
        c.send({ t: 'notice', code: t.pending ? 'settingsNextHand' : 'settingsSaved' });
        this.broadcast(room);
        return;
      }
      case 'run': {
        if (pid !== room.hostId) return this.err(c, 'hostOnly');
        room.running = m.on;
        this.broadcast(room);
        return this.maybeStart(room);
      }
    }
  }

  private refund(room: Room, playerId: string, chips: number) {
    this.store.tx(() => {
      if (chips > 0) this.store.addChips(playerId, chips);
      this.store.deleteSeat(room.code, playerId);
    });
    this.sendMe(playerId);
  }

  loadRoom(code: string): Room | null {
    const existing = this.rooms.get(code);
    if (existing) return existing;
    const row = this.store.table(code);
    if (!row) return null;
    const room = new Room(code, row.host_id, row.settings, this);
    for (const s of this.store.seats(code)) {
      room.table.seats[s.seat] = { playerId: s.player_id, name: s.name, stack: s.stack, sittingOut: false, leaving: false };
    }
    this.rooms.set(code, room);
    return room;
  }

  private joinRoom(c: Conn, room: Room) {
    if (c.room && c.room !== room) {
      const old = c.room;
      old.conns.delete(c);
      this.broadcast(old);
    }
    c.room = room;
    room.conns.add(c);
    c.send({ t: 'chatHistory', items: this.store.recentChat(room.code).map((r) => ({ id: r.id, playerId: r.player_id, name: r.name, text: r.text, ts: r.ts })) });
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
    if (h && h.isComplete && t.handIds.size > 0) this.onHandComplete(room);
    else if (h && !h.isComplete) this.armTurnTimer(room);
    this.broadcast(room);
    if (!h || h.isComplete) this.maybeStart(room);
  }

  private onHandComplete(room: Room) {
    const t = room.table;
    if (room.turnTimer) clearTimeout(room.turnTimer);
    room.turnTimer = null;
    room.turnDeadline = 0;
    room.lastHandIds = new Map(t.handIds);
    const refunds = t.finishHand();
    this.store.tx(() => {
      t.seats.forEach((s, i) => {
        if (s) this.store.upsertSeat(room.code, i, s.playerId, s.stack);
      });
    });
    for (const r of refunds) this.refund(room, r.playerId, r.chips);
    // Players who left during the hand already have their seats freed.
    if (room.nextTimer) clearTimeout(room.nextTimer);
    room.nextTimer = setTimeout(() => {
      room.nextTimer = null;
      this.maybeStart(room, true);
    }, this.opts.resultMs);
  }

  private maybeStart(room: Room, now = false) {
    const t = room.table;
    if (!room.running || !t.canStart()) return;
    if (room.nextTimer && !now) return; // result still on screen or start already scheduled
    if (!now) {
      room.nextTimer = setTimeout(() => {
        room.nextTimer = null;
        this.maybeStart(room, true);
      }, this.opts.startMs);
      return;
    }
    const r = t.startHand(shuffledDeck());
    if (!r.ok) return;
    this.afterChange(room);
  }

  private armTurnTimer(room: Room) {
    const t = room.table;
    const h = t.hand!;
    const key = `${t.handNo}|${h.street}|${h.toAct}|${h.currentBet}|${h.potTotal}`;
    if (room.turnTimer && room.timerKey === key) return; // same turn, keep the clock running
    if (room.turnTimer) clearTimeout(room.turnTimer);
    room.timerKey = key;
    const ms = t.settings.turnSeconds * 1000;
    room.turnDeadline = this.now() + ms;
    room.turnTimer = setTimeout(() => this.fireTimeout(room, key), ms);
  }

  private fireTimeout(room: Room, key: string) {
    room.turnTimer = null;
    const t = room.table;
    const h = t.hand;
    if (!h || h.isComplete || room.timerKey !== key) return;
    const s = t.seats[h.toAct!];
    h.timeout();
    if (s) {
      const n = (room.timeouts.get(s.playerId) ?? 0) + 1;
      room.timeouts.set(s.playerId, n);
      if (n >= 2) s.sittingOut = true; // missed two turns in a row: sit out until back
    }
    this.afterChange(room);
  }

  /** Test hook: make the current turn timer expire now. */
  expireTurn(room: Room) {
    if (!room.turnTimer) return false;
    clearTimeout(room.turnTimer);
    this.fireTimeout(room, room.timerKey);
    return true;
  }

  shutdown() {
    for (const r of this.rooms.values()) {
      if (r.turnTimer) clearTimeout(r.turnTimer);
      if (r.nextTimer) clearTimeout(r.nextTimer);
    }
  }
}
