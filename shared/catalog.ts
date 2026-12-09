// Cosmetics catalog. Cosmetic only: no item gives chips, odds or any game edge.
// No loot boxes or random packs. Items can't be traded, gifted, sold or cashed out.
// Display names live in shared/strings.ts (items.<id>).
export type Slot = 'avatar' | 'frame' | 'emote' | 'moves' | 'felt' | 'cardback';

export interface Item {
  id: string;
  slot: Slot;
  glyph: string; // icon shown in the shop/locker and on the table
  starter: boolean; // free, owned by everyone from the start
  /** Price in minor units for a future checkout. Not shown and not purchasable in this build. */
  priceMinor: number | null;
}

export const CATALOG: Item[] = [
  { id: 'avatar_initials', slot: 'avatar', glyph: 'Aa', starter: true, priceMinor: null },
  { id: 'avatar_fox', slot: 'avatar', glyph: '🦊', starter: true, priceMinor: null },
  { id: 'avatar_robot', slot: 'avatar', glyph: '🤖', starter: false, priceMinor: 199 },
  { id: 'avatar_dragon', slot: 'avatar', glyph: '🐉', starter: false, priceMinor: 199 },
  { id: 'frame_none', slot: 'frame', glyph: '○', starter: true, priceMinor: null },
  { id: 'frame_neon', slot: 'frame', glyph: '◎', starter: false, priceMinor: 149 },
  { id: 'frame_gold', slot: 'frame', glyph: '◉', starter: false, priceMinor: 149 },
  { id: 'emote_thumbs', slot: 'emote', glyph: '👍', starter: true, priceMinor: null },
  { id: 'emote_cheer', slot: 'emote', glyph: '🎉', starter: true, priceMinor: null },
  { id: 'emote_chip', slot: 'emote', glyph: '🪙', starter: true, priceMinor: null },
  { id: 'emote_laugh', slot: 'emote', glyph: '😂', starter: false, priceMinor: 99 },
  { id: 'emote_fire', slot: 'emote', glyph: '🔥', starter: false, priceMinor: 99 },
  { id: 'moves_classic', slot: 'moves', glyph: '↗', starter: true, priceMinor: null },
  { id: 'moves_spin', slot: 'moves', glyph: '🌀', starter: false, priceMinor: 249 },
  { id: 'felt_default', slot: 'felt', glyph: '▭', starter: true, priceMinor: null },
  { id: 'felt_grid', slot: 'felt', glyph: '▦', starter: false, priceMinor: 299 },
  { id: 'cardback_default', slot: 'cardback', glyph: '🂠', starter: true, priceMinor: null },
  { id: 'cardback_circuit', slot: 'cardback', glyph: '⌗', starter: false, priceMinor: 199 },
];

export const ITEM = new Map(CATALOG.map((i) => [i.id, i]));
export const STARTER_IDS = CATALOG.filter((i) => i.starter).map((i) => i.id);
export const DEFAULT_EQUIP: Record<Exclude<Slot, 'emote'>, string> = {
  avatar: 'avatar_initials',
  frame: 'frame_none',
  moves: 'moves_classic',
  felt: 'felt_default',
  cardback: 'cardback_default',
};
