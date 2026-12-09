// Real-money hooks. ALL OFF. Every hook refuses. Turning real money on is never a code-only
// switch: it needs licenses, a lawyer, a certified RNG, a licensed payment processor and the
// owner's yes. Nothing in this file talks to any network service.
import type { Currency } from './db.ts';

export type Refusal = { ok: false; error: 'realMoneyOff' };
const OFF: Refusal = Object.freeze({ ok: false, error: 'realMoneyOff' }) as Refusal;

export const REAL_MONEY = Object.freeze({
  enabled: false as const,
  /** Fee/rake setting. Kept at 0. */
  rakePercent: 0 as const,
  rakeCap: 0 as const,
  prerequisites: Object.freeze(['gaming licenses', 'lawyer review', 'certified RNG (outside lab)', 'licensed payment processor', "owner's yes"]),
});

export interface KycProvider {
  verifyIdentity(playerId: string): Refusal;
}
export interface LocationCheck {
  isAllowedLocation(playerId: string, ip: string): Refusal;
}
export interface PaymentProcessor {
  deposit(playerId: string, amountMinor: number): Refusal;
  withdraw(playerId: string, amountMinor: number): Refusal;
}
export interface ResponsibleGaming {
  setDepositLimit(playerId: string, amountMinor: number, periodDays: number): Refusal;
  selfExclude(playerId: string, days: number): Refusal;
  canPlayReal(playerId: string): Refusal;
}

export const disabledKyc: KycProvider = { verifyIdentity: () => OFF };
export const disabledLocation: LocationCheck = { isAllowedLocation: () => OFF };
export const disabledPayments: PaymentProcessor = { deposit: () => OFF, withdraw: () => OFF };
export const disabledResponsibleGaming: ResponsibleGaming = { setDepositLimit: () => OFF, selfExclude: () => OFF, canPlayReal: () => OFF };

export const hooks = Object.freeze({
  kyc: disabledKyc,
  location: disabledLocation,
  payments: disabledPayments,
  responsibleGaming: disabledResponsibleGaming,
});

/** Gate used by the wallet and table creation. REAL is refused while off. */
export function currencyAllowed(c: Currency): boolean {
  if (c === 'PLAY' || c === 'SESSION') return true;
  return false; // REAL: always refused in this build (REAL_MONEY.enabled is the literal false)
}

/** Rake for a pot. Always 0 in this build; asserted in tests. */
export function rakeFor(_pot: number): number {
  return REAL_MONEY.rakePercent * 0;
}
