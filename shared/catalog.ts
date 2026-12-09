// Cosmetics catalog. Cosmetic only: no item gives chips, odds or any game edge.
// No loot boxes or random packs. Items can't be traded, gifted, sold or cashed out.
// Cosmetics come only from the free defaults or the shop (checkout OFF). Nothing in the game
// (hands, pots, wins) ever grants a cosmetic.
// Display names live in shared/strings.ts (items.<id>); prices in shared/prices.ts (DRAFT);
// art is looked up by item id in /art/manifest.json (tools/build-art-manifest.mjs).
import { ITEM_PRICES } from './prices.ts';

export type Slot = 'avatar' | 'frame' | 'emote' | 'moves' | 'felt' | 'cardback' | 'badge';

export interface Item {
  id: string;
  slot: Slot;
  glyph: string; // fallback icon when no art exists
  starter: boolean; // free, owned by everyone from the start
  art?: string; // art manifest key when it differs from the id
  notSold?: boolean; // never in the shop grid (support badge)
}

const I = (id: string, slot: Slot, glyph: string, starter: boolean): Item => ({ id, slot, glyph, starter });

export const CATALOG: Item[] = [
  // Yuri's 8 adult characters (free). Style A (semi-realistic, 30-50) redo will reuse these ids.
  I('char_maya', 'avatar', 'M', true),
  I('char_kenji', 'avatar', 'K', true),
  I('char_arthur', 'avatar', 'A', true),
  I('char_priya', 'avatar', 'P', true),
  I('char_diego', 'avatar', 'D', true),
  I('char_elena', 'avatar', 'E', true),
  I('char_marcus', 'avatar', 'M', true),
  I('char_hana', 'avatar', 'H', true),
  I('frame_simple', 'frame', '○', true),
  I('frame_neon', 'frame', '◎', false),
  I('frame_star', 'frame', '☆', true),
  I('frame_crown', 'frame', '♔', false),
  I('emote_thumbs', 'emote', '👍', true),
  I('emote_cheer', 'emote', '🎉', true),
  I('emote_chip', 'emote', '🪙', true),
  I('emote_laugh', 'emote', '😂', false),
  I('emote_fire', 'emote', '🔥', false),
  { id: 'felt_neon', slot: 'felt', glyph: '▭', starter: true, art: 'bg_felt_neon' },
  { id: 'felt_galaxy', slot: 'felt', glyph: '🌌', starter: false, art: 'bg_felt_galaxy' },
  I('cardback_neon', 'cardback', '▮', true),
  I('cardback_star', 'cardback', '★', false),
  I('cardback_gold', 'cardback', '◆', false),
  I('moves_classic', 'moves', '↗', true),
  I('moves_spin', 'moves', '🌀', false),
  // Thank-you badge for supporting the app (any tip size). Look only; private to its owner.
  { id: 'badge_support_thanks', slot: 'badge', glyph: '💜', starter: false, art: 'badge-support-thanks', notSold: true },
];

export const ITEM = new Map(CATALOG.map((i) => [i.id, i]));
export const STARTER_IDS = CATALOG.filter((i) => i.starter).map((i) => i.id);
export const priceOf = (id: string): number | null => (ITEM.get(id)?.starter ? null : ITEM_PRICES[id] ?? null);
export const artKey = (id: string): string => ITEM.get(id)?.art ?? id;
export const DEFAULT_EQUIP: Record<Exclude<Slot, 'emote' | 'badge'>, string> = {
  avatar: 'char_maya',
  frame: 'frame_simple',
  moves: 'moves_classic',
  felt: 'felt_neon',
  cardback: 'cardback_neon',
};
/** Extra art keys that are not shop items. */
export const EXTRA_ART = ['player_back', 'chips_stack', 'chip_pink', 'chip_black', 'chip_blue'];
