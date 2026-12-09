// Cosmetics shop. Checkout goes through a payment-processor ADAPTER that is OFF.
// While CHECKOUT_ENABLED is false, buying is impossible (fails closed) no matter which
// adapter is installed. No processor SDK, keys or network calls exist in this codebase.
// Purchases only ever grant the cosmetic item: never chips, odds or any game edge.
import { Store } from './db.ts';
import { ITEM, STARTER_IDS, DEFAULT_EQUIP, Slot } from '../shared/catalog.ts';

export const CHECKOUT_ENABLED = false as const;

export interface CheckoutSession {
  sessionId: string;
  itemId: string;
  playerId: string;
}
export interface PaymentAdapter {
  readonly name: string;
  createCheckout(playerId: string, itemId: string, priceMinor: number): CheckoutSession;
  /** Returns true only for a genuine, paid session the adapter created. */
  confirmPaid(sessionId: string): boolean;
}

/** Default adapter: refuses everything. */
export const disabledAdapter: PaymentAdapter = {
  name: 'disabled',
  createCheckout() {
    throw new Error('shopClosed');
  },
  confirmPaid() {
    return false;
  },
};

export type ShopResult<T = {}> = ({ ok: true } & T) | { ok: false; error: string };

export class Shop {
  constructor(
    private store: Store,
    private opts: { enabled: boolean; adapter: PaymentAdapter } = { enabled: CHECKOUT_ENABLED, adapter: disabledAdapter },
  ) {}

  grantStarters(playerId: string) {
    for (const id of STARTER_IDS) this.store.grantItem(playerId, id, 'starter');
  }

  locker(playerId: string) {
    const owned = this.store.ownedItems(playerId);
    const equipped = { ...DEFAULT_EQUIP, ...this.store.equipped(playerId) };
    return { owned, equipped };
  }

  equip(playerId: string, itemId: unknown): ShopResult {
    if (typeof itemId !== 'string') return { ok: false, error: 'badRequest' };
    const item = ITEM.get(itemId);
    if (!item || item.slot === 'emote') return { ok: false, error: 'badItem' };
    if (!this.store.ownedItems(playerId).includes(itemId)) return { ok: false, error: 'notOwned' };
    this.store.equip(playerId, item.slot, itemId);
    return { ok: true };
  }

  owns(playerId: string, itemId: string): boolean {
    return this.store.ownedItems(playerId).includes(itemId);
  }

  startCheckout(playerId: string, itemId: unknown): ShopResult<{ session: CheckoutSession }> {
    if (!this.opts.enabled) return { ok: false, error: 'shopClosed' };
    if (typeof itemId !== 'string') return { ok: false, error: 'badRequest' };
    const item = ITEM.get(itemId);
    if (!item || item.starter || item.priceMinor === null) return { ok: false, error: 'badItem' };
    if (this.owns(playerId, itemId)) return { ok: false, error: 'alreadyOwned' };
    try {
      return { ok: true, session: this.opts.adapter.createCheckout(playerId, itemId, item.priceMinor) };
    } catch {
      return { ok: false, error: 'shopClosed' };
    }
  }

  /** Processor callback: grants the item only (never chips). */
  completeCheckout(session: CheckoutSession): ShopResult {
    if (!this.opts.enabled) return { ok: false, error: 'shopClosed' };
    if (!this.opts.adapter.confirmPaid(session.sessionId)) return { ok: false, error: 'notPaid' };
    const item = ITEM.get(session.itemId);
    if (!item || item.starter) return { ok: false, error: 'badItem' };
    this.store.grantItem(session.playerId, session.itemId, 'purchase');
    return { ok: true };
  }
}

export type { Slot };
