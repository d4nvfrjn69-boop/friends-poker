// The ONLY module that moves chips. Double-entry ledger: each transaction's entries sum to
// zero, all in one currency. Cached balances are checked against the ledger by audit().
//
// Two chip ledgers that NEVER mix:
//   PLAY  = daily chips (player wallets). Cap = ECONOMY.maxChipBalance (see economy.ts, FINAL).
//   SESSION = room chips (one issuer + seat accounts per room session). Reset on leave /
//             endSession / server restart. Never touch daily balances.
import { Store, Currency } from './db.ts';
import { currencyAllowed } from './realmoney.ts';
import { ECONOMY } from './economy.ts';

export const STARTING_CHIPS = 10000;
export const DAILY_CHIPS = 5000;

export const walletId = (playerId: string, c: Currency = 'PLAY') => `wallet:${c}:${playerId}`;
/** Room-chip seat account for one room session (SESSION currency). */
export const seatId = (tableId: string, session: number, playerId: string) => `seat:${tableId}:${session}:${playerId}`;
export const roomIssuerId = (tableId: string, session: number) => `issuer:room:${tableId}:${session}`;
export const issuerId = (what: 'grant' | 'daily' | 'prize' | 'sngclip', c: Currency = 'PLAY') => `issuer:${what}:${c}`;

export class WalletError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

export interface Entry {
  account: string;
  delta: number;
}

export class Wallet {
  /** Set only inside settleHand(): the one way chips can move between two players. */
  private settling: string | null = null;
  constructor(private store: Store, private now: () => number = Date.now, public maxChipBalance = ECONOMY.maxChipBalance) {}

  ensureAccount(id: string, owner: string, kind: 'wallet' | 'seat' | 'issuer', currency: Currency, allowNegative = false) {
    if (!currencyAllowed(currency)) throw new WalletError('realMoneyOff');
    const r = this.store.get<{ currency: Currency }>('SELECT currency FROM accounts WHERE id = ?', id);
    if (r) {
      if (r.currency !== currency) throw new WalletError('currencyMismatch');
      return;
    }
    this.store.run('INSERT INTO accounts (id, owner, kind, currency, allow_negative, balance) VALUES (?, ?, ?, ?, ?, 0)', id, owner, kind, currency, allowNegative ? 1 : 0);
  }

  account(id: string) {
    return this.store.get<{ id: string; owner: string; currency: Currency; balance: number; allow_negative: number; kind: string }>('SELECT id, owner, currency, balance, allow_negative, kind FROM accounts WHERE id = ?', id);
  }

  balance(id: string): number {
    return this.account(id)?.balance ?? 0;
  }

  /** Post one balanced transaction. Fails closed on anything odd. Returns the tx id. */
  post(kind: string, reason: string, actor: string, ref: string | null, entries: Entry[]): number {
    if (!entries.length) throw new WalletError('emptyTx');
    let sum = 0;
    for (const e of entries) {
      if (!Number.isSafeInteger(e.delta)) throw new WalletError('badAmount');
      sum += e.delta;
    }
    if (sum !== 0) throw new WalletError('unbalanced');
    return this.store.tx(() => {
      const accts = entries.map((e) => {
        const a = this.account(e.account);
        if (!a) throw new WalletError('noAccount');
        return a;
      });
      const currency = accts[0].currency;
      if (accts.some((a) => a.currency !== currency)) throw new WalletError('currencyMismatch');
      if (!currencyAllowed(currency)) throw new WalletError('realMoneyOff');
      // Room chips (SESSION) and daily chips (PLAY) never meet: the one-currency rule above
      // refuses any posting that touches both ledgers.
      // NO CHIP TRANSFERS BETWEEN PLAYERS outside a hand: a transaction touching accounts of
      // two or more different players is refused unless it is the live hand's pot settlement.
      const owners = new Set(accts.filter((a) => a.kind === 'wallet' || a.kind === 'seat').map((a) => a.owner));
      if (owners.size > 1 && !(kind === 'hand' && this.settling !== null && this.settling === ref)) throw new WalletError('noPlayerTransfers');
      const txId = Number(this.store.run('INSERT INTO ledger_tx (kind, reason, actor, currency, ref, ts) VALUES (?, ?, ?, ?, ?, ?)', kind, reason, actor, currency, ref, this.now()).lastInsertRowid);
      for (const e of entries) {
        if (e.delta === 0) continue;
        const r = this.store.run('UPDATE accounts SET balance = balance + ? WHERE id = ? AND (allow_negative = 1 OR balance + ? >= 0)', e.delta, e.account, e.delta);
        if (r.changes !== 1) throw new WalletError('insufficientChips');
        this.store.run('INSERT INTO ledger_entries (tx_id, account_id, delta, currency) VALUES (?, ?, ?, ?)', txId, e.account, e.delta, currency);
      }
      return txId;
    });
  }

  transfer(kind: string, reason: string, actor: string, ref: string | null, from: string, to: string, amount: number): number {
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new WalletError('badAmount');
    return this.post(kind, reason, actor, ref, [
      { account: from, delta: -amount },
      { account: to, delta: amount },
    ]);
  }

  /** Room chips for a seat (host-set stack) from this room session's issuer. SESSION only. */
  grantRoomChips(tableId: string, session: number, playerId: string, amount: number, kind: 'sit' | 'rebuy') {
    this.ensureAccount(roomIssuerId(tableId, session), 'system', 'issuer', 'SESSION', true);
    this.ensureAccount(seatId(tableId, session, playerId), playerId, 'seat', 'SESSION');
    return this.transfer(kind === 'sit' ? 'roomChips' : 'roomRebuy', 'room chips', 'system', tableId, roomIssuerId(tableId, session), seatId(tableId, session, playerId), amount);
  }

  /** Reset a seat's room chips back to the room issuer (leave / session end / restart). */
  resetRoomChips(tableId: string, session: number, playerId: string): number {
    const acct = seatId(tableId, session, playerId);
    const bal = this.balance(acct);
    if (bal > 0) this.transfer('roomReset', 'room chips reset', 'system', tableId, acct, roomIssuerId(tableId, session), bal);
    return bal;
  }

  /** Credit daily chips (PLAY) to a wallet, clipped at the cap; the clipped amount is logged. */
  creditCapped(kind: 'daily' | 'sngPrize' | 'grant', issuer: string, playerId: string, amount: number, reason: string, ref: string | null): { credited: number; clipped: number } {
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new WalletError('badAmount');
    const room = this.maxChipBalance - this.balance(walletId(playerId));
    const credited = Math.max(0, Math.min(amount, room));
    const clipped = amount - credited;
    if (credited <= 0) throw new WalletError('atCap');
    this.transfer(kind, clipped > 0 ? `${reason} (clipped ${clipped} at cap ${this.maxChipBalance})` : reason, 'system', ref, issuer, walletId(playerId), credited);
    return { credited, clipped };
  }

  /** Sit & Go prize payout (play chips into the daily wallet, capped). Prizes are chips only. */
  payPrize(tournamentRef: string, playerId: string, amount: number) {
    this.ensureAccount(issuerId('prize'), 'system', 'issuer', 'PLAY', true);
    return this.creditCapped('sngPrize', issuerId('prize'), playerId, amount, 'Sit & Go prize', tournamentRef);
  }

  /** Sit & Go entry: daily play chips (PLAY) from the player's wallet into this tournament's PLAY escrow. One balanced tx. */
  sngEnter(escrow: string, tableId: string, playerId: string, entry: number) {
    this.ensureAccount(escrow, 'system', 'issuer', 'PLAY');
    return this.transfer('sngEntry', 'Sit & Go entry', playerId, tableId, walletId(playerId), escrow, entry);
  }

  /** Sit & Go refund (left before the start, cancelled, or the server restarted): the entry goes back from the escrow,
   *  capped at ECONOMY.maxChipBalance like every other credit. A clipped part goes to the system sink with its own ledger tx. */
  sngRefund(escrow: string, tableId: string, playerId: string, entry: number): { credited: number; clipped: number } {
    return this.escrowCredit('sngRefund', 'Sit & Go entry returned', escrow, tableId, playerId, entry);
  }

  /** Sit & Go prize: paid ONLY from the tournament escrow (never minted), clipped at the cap. The clipped part is logged in
   *  the ledger reason and moved to a system sink, never to another player. */
  payFromEscrow(escrow: string, ref: string, playerId: string, amount: number): { credited: number; clipped: number } {
    return this.escrowCredit('sngPrize', 'Sit & Go prize', escrow, ref, playerId, amount);
  }

  /** One capped credit from a Sit & Go escrow to a player's daily wallet, in one DB transaction. Fails closed on a bad
   *  amount, a missing or non-PLAY escrow/wallet, or an escrow that cannot cover the amount. */
  private escrowCredit(kind: 'sngPrize' | 'sngRefund', label: string, escrow: string, ref: string, playerId: string, amount: number): { credited: number; clipped: number } {
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new WalletError('badAmount');
    if (typeof playerId !== 'string' || !playerId || typeof escrow !== 'string' || !escrow.startsWith('escrow:sng:')) throw new WalletError('badRef');
    const e = this.account(escrow);
    const w = this.account(walletId(playerId));
    if (!e || e.currency !== 'PLAY' || !w || w.currency !== 'PLAY' || w.kind !== 'wallet') throw new WalletError('noAccount');
    if (e.balance < amount) throw new WalletError('insufficientChips');
    return this.store.tx(() => {
      const room = Math.max(0, this.maxChipBalance - this.balance(walletId(playerId)));
      const credited = Math.min(amount, room);
      const clipped = amount - credited;
      if (credited > 0) this.transfer(kind, clipped > 0 ? `${label} (clipped ${clipped} at cap ${this.maxChipBalance})` : label, 'system', ref, escrow, walletId(playerId), credited);
      if (clipped > 0) {
        this.ensureAccount(issuerId('sngclip'), 'system', 'issuer', 'PLAY', true);
        this.transfer('sngClip', `${label} clipped at cap ${this.maxChipBalance}: ${clipped} for ${playerId}`, 'system', ref, escrow, issuerId('sngclip'), clipped);
      }
      return { credited, clipped };
    });
  }

  /** Pot settlement for one finished hand: only seat accounts at that table, only players
   *  dealt into that hand, each hand reference settled at most once. */
  settleHand(tableId: string, handRef: string, participants: string[], entries: Entry[]): number {
    if (!handRef.startsWith(tableId + '#')) throw new WalletError('badSettlement');
    const who = new Set(participants);
    for (const e of entries) {
      const a = this.account(e.account);
      if (!a || a.kind !== 'seat' || a.currency !== 'SESSION' || !e.account.startsWith(`seat:${tableId}:`) || !who.has(a.owner)) throw new WalletError('badSettlement');
    }
    if (this.store.get('SELECT id FROM ledger_tx WHERE kind = ? AND ref = ?', 'hand', handRef)) throw new WalletError('alreadySettled');
    this.settling = handRef;
    try {
      return this.post('hand', 'hand ' + handRef.split('#')[1], 'system', handRef, entries);
    } finally {
      this.settling = null;
    }
  }

  /** New player: wallet + starting chips from the PLAY issuer. */
  openPlayer(playerId: string) {
    this.store.tx(() => {
      this.ensureAccount(issuerId('grant'), 'system', 'issuer', 'PLAY', true);
      this.ensureAccount(walletId(playerId), playerId, 'wallet', 'PLAY');
      this.transfer('grant', 'starting chips', 'system', null, issuerId('grant'), walletId(playerId), STARTING_CHIPS);
    });
  }

  /** Free daily chips, clipped at the cap. Returns the amount credited. */
  daily(playerId: string, day: string): number {
    this.ensureAccount(issuerId('daily'), 'system', 'issuer', 'PLAY', true);
    return this.creditCapped('daily', issuerId('daily'), playerId, DAILY_CHIPS, 'free daily chips ' + day, day).credited;
  }

  ledgerFor(accountId: string, limit = 50) {
    return this.store.all<{ id: number; kind: string; reason: string; actor: string; ts: number; delta: number; currency: string }>(
      `SELECT t.id, t.kind, t.reason, t.actor, t.ts, e.delta, e.currency FROM ledger_entries e JOIN ledger_tx t ON t.id = e.tx_id
       WHERE e.account_id = ? ORDER BY t.id DESC LIMIT ?`, accountId, limit);
  }

  /** Audit: cached balances equal ledger sums; every tx balances; each currency nets to zero. */
  audit(): { ok: boolean; problems: string[] } {
    const problems: string[] = [];
    for (const r of this.store.all<any>(`SELECT a.id, a.balance, COALESCE(SUM(e.delta),0) AS s FROM accounts a LEFT JOIN ledger_entries e ON e.account_id = a.id GROUP BY a.id`))
      if (Number(r.balance) !== Number(r.s)) problems.push('balance:' + r.id);
    for (const r of this.store.all<any>('SELECT tx_id, SUM(delta) AS s, COUNT(DISTINCT currency) AS c FROM ledger_entries GROUP BY tx_id'))
      if (Number(r.s) !== 0 || Number(r.c) !== 1) problems.push('tx:' + r.tx_id);
    for (const r of this.store.all<any>('SELECT currency, SUM(balance) AS s FROM accounts GROUP BY currency'))
      if (Number(r.s) !== 0) problems.push('currency:' + r.currency);
    for (const r of this.store.all<any>('SELECT e.tx_id FROM ledger_entries e JOIN accounts a ON a.id = e.account_id WHERE a.currency <> e.currency'))
      problems.push('mixed:' + r.tx_id);
    return { ok: problems.length === 0, problems };
  }
}
