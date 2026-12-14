// DRAFT PRICES: waiting on Woody's final yes. Placeholder numbers for the web Style Shop.
// One config file for every price (Judy: web singles 0.99 / 1.99 plus direct bundles; no coin
// packs, no store currency; 0.49 singles are App Store only and are NOT in the web config).
// Checkout is OFF: nothing can be charged in this build. Prices are for cosmetics only; chips
// are never sold and never have a price.
export const PRICES_STATUS = 'DRAFT' as const;
export const PRICE_CURRENCY = 'USD' as const;

/** Single items: price in cents. Items not listed here are free defaults or not for sale. */
export const ITEM_PRICES: Record<string, number> = {
  frame_neon: 99,
  frame_crown: 199,
  emote_laugh: 99,
  emote_fire: 99,
  felt_galaxy: 199,
  cardback_star: 99,
  cardback_gold: 199,
  moves_spin: 99,
};

/** Direct-purchase bundles: you see exactly which items you get (never random). */
export const BUNDLES: { id: string; items: string[]; cents: number }[] = [
  { id: 'bundle_neon5', items: ['frame_neon', 'cardback_star', 'emote_laugh', 'emote_fire', 'moves_spin'], cents: 299 },
  { id: 'bundle_lux3', items: ['felt_galaxy', 'frame_crown', 'cardback_gold'], cents: 299 },
];

/** Shop price label, e.g. "$0.99". Only for cosmetics prices, never for chips. */
export function fmtPrice(cents: number): string {
  return '$' + (cents / 100).toFixed(2);
}

/** "Support the app" tip jar (DRAFT amounts, web only, same OFF checkout flag). Tips go only
 *  to the app owner; there is no recipient field anywhere. Any tip size gets the same one
 *  look-only thank-you badge. */
export const TIP_CENTS = [300, 500, 1000] as const;
export const SUPPORT_BADGE = 'badge_support_thanks';

/** One switch for checkout and tips (server/shop.ts re-exports it). While false, the shop and the tip jar are closed. */
export const CHECKOUT_ENABLED = false as const;
