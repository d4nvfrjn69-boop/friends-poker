// Quick-chat: a fixed, free set of short friendly phrases. Sent by id only; the text lives in shared/strings.ts.
export const QUICK_CHAT_IDS = ['qc_nice_hand', 'qc_good_luck', 'qc_thinking', 'qc_brb', 'qc_good_game', 'qc_oops'] as const;
export type QuickChatId = (typeof QUICK_CHAT_IDS)[number];

const SET: ReadonlySet<string> = new Set(QUICK_CHAT_IDS);
export function isQuickChatId(v: unknown): v is QuickChatId {
  return typeof v === 'string' && SET.has(v);
}

/** How long a phrase bubble stays on screen (ms). */
export const QUICK_CHAT_SHOW_MS = 6000;

export interface QuickChatBubbleLike {
  seat: number;
  at: number;
  playerId?: string;
}

/** Milliseconds until this bubble's own 6 s are over (0 when it is over). Each bubble gets a timeout of this length. */
export function quickChatRemainingMs(at: number, now: number): number {
  return Math.max(0, QUICK_CHAT_SHOW_MS - (now - at));
}

/** True when the viewer has muted or blocked this sender (checked at render time, so a bubble already on screen goes away at once). */
export function quickChatSenderHidden(playerId: string | undefined, muted: readonly string[], blocks: readonly string[]): boolean {
  return !!playerId && (muted.includes(playerId) || blocks.includes(playerId));
}

/** The newest bubble of a seat that is still inside its 6 s and whose sender is not muted or blocked by the viewer. */
export function visibleQuickChat<T extends QuickChatBubbleLike>(list: readonly T[], seat: number, now: number, muted: readonly string[], blocks: readonly string[]): T | undefined {
  return list.filter((x) => x.seat === seat && now - x.at < QUICK_CHAT_SHOW_MS && !quickChatSenderHidden(x.playerId, muted, blocks)).slice(-1)[0];
}
