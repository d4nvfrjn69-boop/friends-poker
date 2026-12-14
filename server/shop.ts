// Cosmetics shop. Checkout goes through a payment-processor ADAPTER that is OFF.
// While CHECKOUT_ENABLED is false, buying is impossible (fails closed) no matter which
// adapter is installed. No processor SDK, keys or network calls exist in this codebase.
// Purchases only ever grant the cosmetic item: never chips, odds or any game edge.
import { Store } from './db.ts';
import { ITEM, STARTER_IDS, DEFAULT_EQUIP, Slot, priceOf } from '../shared/catalog.ts';
import { BUNDLES, TIP_CENTS, SUPPORT_BADGE, CHECKOUT_ENABLED } from '../shared/prices.ts';

export { CHECKOUT_ENABLED };


export interface CheckoutSession {
  sessionId: string;
  itemIds: string[];
  playerId: string;
  cents: number;
}
export interface PaymentAdapter {
  readonly name: string;
  createCheckout(playerId: string, itemIds: string[], cents: number): CheckoutSession;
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
    if (!item || item.slot === 'emote' || item.slot === 'badge') return { ok: false, error: 'badItem' };
    if (!this.store.ownedItems(playerId).includes(itemId)) return { ok: false, error: 'notOwned' };
    this.store.equip(playerId, item.slot, itemId);
    return { ok: true };
  }

  owns(playerId: string, itemId: string): boolean {
    return this.store.ownedItems(playerId).includes(itemId);
  }

  /** Expand a cart (item ids and bundle ids) into items + total. Fails closed on anything odd. */
  priceCart(playerId: string, cart: unknown): ShopResult<{ itemIds: string[]; cents: number }> {
    if (!Array.isArray(cart) || cart.length === 0 || cart.length > 20) return { ok: false, error: 'badRequest' };
    const owned = new Set(this.store.ownedItems(playerId));
    const ids = new Set<string>();
    let cents = 0;
    for (const entry of cart) {
      if (typeof entry !== 'string') return { ok: false, error: 'badRequest' };
      const bundle = BUNDLES.find((b) => b.id === entry);
      if (bundle) {
        cents += bundle.cents;
        for (const i of bundle.items) ids.add(i);
        continue;
      }
      const p = priceOf(entry);
      if (p === null) return { ok: false, error: 'badItem' };
      if (owned.has(entry)) return { ok: false, error: 'alreadyOwned' };
      if (ids.has(entry)) return { ok: false, error: 'badRequest' };
      ids.add(entry);
      cents += p;
    }
    return { ok: true, itemIds: [...ids], cents };
  }

  /** Checkout for a whole cart. OFF in this build: refused before anything else happens. */
  startCheckout(playerId: string, cart: unknown): ShopResult<{ session: CheckoutSession }> {
    if (!this.opts.enabled) return { ok: false, error: 'shopClosed' };
    const priced = this.priceCart(playerId, cart);
    if (!priced.ok) return priced;
    try {
      return { ok: true, session: this.opts.adapter.createCheckout(playerId, priced.itemIds, priced.cents) };
    } catch {
      return { ok: false, error: 'shopClosed' };
    }
  }

  /** "Support the app" tip. Recipient is always the app owner: there is no recipient input.
   *  Same OFF flag as checkout: refused before anything else while off. */
  startTip(playerId: string, cents: unknown): ShopResult<{ session: CheckoutSession }> {
    if (!this.opts.enabled) return { ok: false, error: 'shopClosed' };
    if (!isTipAmount(cents)) return { ok: false, error: 'badRequest' };
    try {
      return { ok: true, session: this.opts.adapter.createCheckout(playerId, [SUPPORT_BADGE], cents) };
    } catch {
      return { ok: false, error: 'shopClosed' };
    }
  }

  /** Paid tip: grants the one look-only thank-you badge through the locker (never chips). */
  completeTip(session: CheckoutSession): ShopResult {
    if (!this.opts.enabled) return { ok: false, error: 'shopClosed' };
    if (!this.opts.adapter.confirmPaid(session.sessionId)) return { ok: false, error: 'notPaid' };
    if (session.itemIds.length !== 1 || session.itemIds[0] !== SUPPORT_BADGE) return { ok: false, error: 'badItem' };
    if (!this.store.ownedItems(session.playerId).includes(SUPPORT_BADGE)) this.store.grantItem(session.playerId, SUPPORT_BADGE, 'support');
    return { ok: true };
  }

  /** Processor callback: grants the cosmetic items only (never chips). The ONLY grant path besides starters. */
  completeCheckout(session: CheckoutSession): ShopResult {
    if (!this.opts.enabled) return { ok: false, error: 'shopClosed' };
    if (!this.opts.adapter.confirmPaid(session.sessionId)) return { ok: false, error: 'notPaid' };
    for (const id of session.itemIds) {
      const item = ITEM.get(id);
      if (!item || item.starter) return { ok: false, error: 'badItem' };
    }
    for (const id of session.itemIds) this.store.grantItem(session.playerId, id, 'purchase');
    return { ok: true };
  }
}

export const isTipAmount = (c: unknown): c is number => typeof c === 'number' && (TIP_CENTS as readonly number[]).includes(c);

export type { Slot };
