// Input validation for everything a client can send. Anything unexpected is rejected.
import { ActionType } from './engine/hand.ts';
import { isSngSeats } from '../shared/sitgo.ts';
import { hasBadWord } from '../shared/filter.ts';
import { CLIENT_SEED_RE } from '../shared/fairness.ts';

const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} _.'-]*[\p{L}\p{N}.]$/u;
export const NAME_MAX = 16;
export const TABLE_NAME_MAX = 24;
export const CHAT_MAX = 200;
export const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const TABLE_ID_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{16}$/;
export const INVITE_CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;
export const INVITE_TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;
const PID_RE = /^[0-9a-f-]{36}$/;

function cleanLabel(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const s = v.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (s.length < 2 || s.length > max) return null;
  if (!NAME_RE.test(s)) return null;
  if (hasBadWord(s)) return null;
  return s;
}
export const cleanName = (v: unknown) => cleanLabel(v, NAME_MAX);
export const cleanTableName = (v: unknown) => cleanLabel(v, TABLE_NAME_MAX);

export function cleanChat(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length === 0 || s.length > CHAT_MAX) return null;
  return s;
}

export function normalizeInviteCode(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 20) return null;
  const s = v.toUpperCase().replace(/[\s-]/g, '');
  return INVITE_CODE_RE.test(s) ? s : null;
}

export type ClientMsg =
  | { t: 'hello'; token: string }
  | { t: 'signup'; name: string }
  | { t: 'rename'; name: string }
  | { t: 'createTable'; name: string; settings: unknown }
  | { t: 'createSitGo'; name: string; seats: number }
  | { t: 'openTable'; id: string }
  | { t: 'useInvite'; token?: string; code?: string }
  | { t: 'leaveTable' }
  | { t: 'sit'; seat: number }
  | { t: 'stand' }
  | { t: 'rebuy' }
  | { t: 'sitOut'; out: boolean }
  | { t: 'act'; action: ActionType; amount?: number; hand: number }
  | { t: 'chat'; text: string }
  | { t: 'chatRemove'; id: number }
  | { t: 'report'; chatId: number }
  | { t: 'block'; playerId: string; on: boolean }
  | { t: 'settings'; settings: unknown }
  | { t: 'run'; on: boolean }
  | { t: 'lock'; on: boolean }
  | { t: 'approve'; playerId: string; ok: boolean }
  | { t: 'kick'; playerId: string }
  | { t: 'ban'; playerId: string }
  | { t: 'chatMute'; playerId: string; on: boolean }
  | { t: 'newInvite' }
  | { t: 'endSession' }
  | { t: 'stats' }
  | { t: 'seed'; commit: string; seed: string }
  | { t: 'emote'; item: string }
  | { t: 'quickChat'; id: string }
  | { t: 'equip'; item: string }
  | { t: 'checkout'; cart: string[] }
  | { t: 'tip'; cents: number }
  | { t: 'review' }
  | { t: 'history' }
  | { t: 'claimDaily' }
  | { t: 'ping' };

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isPid = (v: unknown): v is string => typeof v === 'string' && PID_RE.test(v);
const isItem = (v: unknown): v is string => typeof v === 'string' && /^[a-z][a-z0-9_]{0,31}$/.test(v);
const ACTIONS = new Set(['fold', 'check', 'call', 'raise']);

export function parseClientMsg(raw: string): ClientMsg | null {
  if (typeof raw !== 'string' || raw.length > 4096) return null;
  let o: any;
  try {
    o = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!o || typeof o !== 'object' || Array.isArray(o) || typeof o.t !== 'string') return null;
  switch (o.t) {
    case 'hello':
      return typeof o.token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(o.token) ? { t: 'hello', token: o.token } : null;
    case 'signup':
    case 'rename':
      return typeof o.name === 'string' && o.name.length <= 64 ? { t: o.t, name: o.name } : null;
    case 'createTable':
      return typeof o.name === 'string' && o.name.length <= 64 ? { t: 'createTable', name: o.name, settings: o.settings } : null;
    case 'createSitGo':
      // Only name and seats. No entry, stake, level length, stack, prize or blind field exists: nothing is staked and the rest is fixed server-side.
      return typeof o.name === 'string' && o.name.length <= 64 && isSngSeats(o.seats) && Object.keys(o).length === 3
        ? { t: 'createSitGo', name: o.name, seats: o.seats }
        : null;
    case 'settings':
      return { t: 'settings', settings: o.settings };
    case 'openTable':
      return typeof o.id === 'string' && TABLE_ID_RE.test(o.id) ? { t: 'openTable', id: o.id } : null;
    case 'useInvite':
      if (typeof o.token === 'string' && INVITE_TOKEN_RE.test(o.token)) return { t: 'useInvite', token: o.token };
      if (typeof o.code === 'string') {
        const code = normalizeInviteCode(o.code);
        return code ? { t: 'useInvite', code } : null;
      }
      return null;
    case 'sit':
      return isInt(o.seat) && o.seat >= 0 && o.seat < 9 ? { t: 'sit', seat: o.seat } : null;
    case 'sitOut':
      return isBool(o.out) ? { t: 'sitOut', out: o.out } : null;
    case 'run':
    case 'lock':
      return isBool(o.on) ? { t: o.t, on: o.on } : null;
    case 'act':
      if (!ACTIONS.has(o.action) || !isInt(o.hand)) return null;
      if (o.action === 'raise') return isInt(o.amount) && o.amount > 0 ? { t: 'act', action: 'raise', amount: o.amount, hand: o.hand } : null;
      return o.amount === undefined ? { t: 'act', action: o.action, hand: o.hand } : null;
    case 'chat':
      return typeof o.text === 'string' && o.text.length <= 1000 ? { t: 'chat', text: o.text } : null;
    case 'chatRemove':
      return isInt(o.id) && o.id > 0 ? { t: 'chatRemove', id: o.id } : null;
    case 'report':
      return isInt(o.chatId) && o.chatId > 0 ? { t: 'report', chatId: o.chatId } : null;
    case 'block':
      return isPid(o.playerId) && isBool(o.on) ? { t: 'block', playerId: o.playerId, on: o.on } : null;
    case 'approve':
      return isPid(o.playerId) && isBool(o.ok) ? { t: 'approve', playerId: o.playerId, ok: o.ok } : null;
    case 'kick':
    case 'ban':
      return isPid(o.playerId) ? { t: o.t, playerId: o.playerId } : null;
    case 'chatMute':
      return isPid(o.playerId) && isBool(o.on) ? { t: 'chatMute', playerId: o.playerId, on: o.on } : null;
    case 'seed':
      return typeof o.commit === 'string' && /^[0-9a-f]{64}$/.test(o.commit) && typeof o.seed === 'string' && CLIENT_SEED_RE.test(o.seed)
        ? { t: 'seed', commit: o.commit, seed: o.seed }
        : null;
    case 'quickChat':
      // Only a phrase id. No text field exists: phrases are fixed and rendered from shared/strings.ts.
      return typeof o.id === 'string' && /^[a-z][a-z0-9_]{0,31}$/.test(o.id) && Object.keys(o).length === 2 ? { t: 'quickChat', id: o.id } : null;
    case 'emote':
    case 'equip':
      return isItem(o.item) ? { t: o.t, item: o.item } : null;
    case 'tip':
      // Only an amount. No recipient field exists: tips go to the app owner only.
      return isInt(o.cents) && Object.keys(o).length === 2 ? { t: 'tip', cents: o.cents } : null;
    case 'checkout':
      return Array.isArray(o.cart) && o.cart.length >= 1 && o.cart.length <= 20 && o.cart.every(isItem) ? { t: 'checkout', cart: o.cart } : null;
    case 'leaveTable':
    case 'stand':
    case 'rebuy':
    case 'claimDaily':
    case 'newInvite':
    case 'endSession':
    case 'stats':
    case 'review':
    case 'history':
    case 'ping':
      return { t: o.t };
    default:
      return null;
  }
}

// Name spoofing guard (red-team 2026-12-14, Medium 2): compare names by a folded key, so lookalike letters,
// full-width forms, case and spacing cannot copy another player's name.
const CONFUSABLES: Record<string, string> = {
  '\u0430': 'a', '\u0435': 'e', '\u043e': 'o', '\u0440': 'p', '\u0441': 'c', '\u0443': 'y', '\u0445': 'x', '\u0456': 'i', '\u0458': 'j', '\u0455': 's', '\u04bb': 'h', '\u0501': 'd', '\u051b': 'q', '\u051d': 'w',
  '\u03b1': 'a', '\u03b5': 'e', '\u03bf': 'o', '\u03c1': 'p', '\u03b9': 'i', '\u03ba': 'k', '\u03bd': 'v', '\u03c4': 't', '\u03c5': 'u', '\u03c7': 'x',
  '\u0448': 'w', '\u0449': 'w', '\u043c': 'm', '\u043f': 'n', '\u0438': 'u', '\u0433': 'r', '\u0431': 'b', '\u0446': 'u', '\u0447': 'y',
  '\u0131': 'i', '\u0142': 'l', '\u01c0': 'l', '\u0261': 'g',
  '0': 'o', '1': 'l', '|': 'l', '!': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's',
};
export function nameKey(name: string): string {
  const base = name.normalize('NFKC').toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '');
  let out = '';
  for (const ch of base) out += CONFUSABLES[ch] ?? ch;
  return out.replace(/[^\p{L}\p{N}]+/gu, '');
}
const RESERVED_KEYS = new Set(['host', 'system', 'server', 'dealer', 'admin', 'administrator', 'table', 'friends poker', 'friendspoker', 'you', 'bot', 'moderator', 'mod', 'support'].map(nameKey));
export function isReservedName(name: string): boolean {
  return RESERVED_KEYS.has(nameKey(name));
}
