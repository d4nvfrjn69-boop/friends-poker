// The ONLY module that moves chips. Double-entry ledger: each transaction's entries sum to
// zero, all in one currency. Cached balances are checked against the ledger by audit().
import { Store, Currency } from './db.ts';
import { currencyAllowed } from './realmoney.ts';

export const STARTING_CHIPS = 10000;
export const DAILY_CHIPS = 5000;

export const walletId = (playerId: string, c: Currency = 'PLAY') => `wallet:${c}:${playerId}`;
export const seatId = (tableId: string, playerId: string) => `seat:${tableId}:${playerId}`;
export const issuerId = (what: 'grant' | 'daily', c: Currency = 'PLAY') => `issuer:${what}:${c}`;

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
  constructor(private store: Store, private now: () => number = Date.now) {}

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
    return this.store.get<{ id: string; currency: Currency; balance: number; allow_negative: number; kind: string }>('SELECT id, currency, balance, allow_negative, kind FROM accounts WHERE id = ?', id);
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

  /** New player: wallet + starting chips from the PLAY issuer. */
  openPlayer(playerId: string) {
    this.store.tx(() => {
      this.ensureAccount(issuerId('grant'), 'system', 'issuer', 'PLAY', true);
      this.ensureAccount(walletId(playerId), playerId, 'wallet', 'PLAY');
      this.transfer('grant', 'starting chips', 'system', null, issuerId('grant'), walletId(playerId), STARTING_CHIPS);
    });
  }

  daily(playerId: string, day: string) {
    this.ensureAccount(issuerId('daily'), 'system', 'issuer', 'PLAY', true);
    this.transfer('daily', 'free daily chips ' + day, 'system', day, issuerId('daily'), walletId(playerId), DAILY_CHIPS);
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
