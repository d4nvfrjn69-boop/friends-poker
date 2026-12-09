// Quick-chat: a fixed, free set of short friendly phrases. Sent by id only; the text lives in shared/strings.ts.
export const QUICK_CHAT_IDS = ['qc_nice_hand', 'qc_good_luck', 'qc_thinking', 'qc_brb', 'qc_good_game', 'qc_oops'] as const;
export type QuickChatId = (typeof QUICK_CHAT_IDS)[number];

const SET: ReadonlySet<string> = new Set(QUICK_CHAT_IDS);
export function isQuickChatId(v: unknown): v is QuickChatId {
  return typeof v === 'string' && SET.has(v);
}

/** How long a phrase bubble stays on screen (ms). */
export const QUICK_CHAT_SHOW_MS = 6000;
