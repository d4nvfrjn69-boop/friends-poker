// Input validation for everything a client can send. Anything unexpected is rejected.
import { ActionType } from './engine/hand.ts';

const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} _.'-]{0,14}[\p{L}\p{N}.]$|^[\p{L}\p{N}]$/u;
export const NAME_MAX = 16;
export const CHAT_MAX = 200;
export const CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

export function cleanName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (s.length < 2 || s.length > NAME_MAX) return null;
  if (!NAME_RE.test(s)) return null;
  return s;
}

export function cleanChat(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  // drop control and bidi-override characters, collapse whitespace
  const s = v.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length === 0 || s.length > CHAT_MAX) return null;
  return s;
}

export type ClientMsg =
  | { t: 'hello'; token: string }
  | { t: 'signup'; name: string }
  | { t: 'rename'; name: string }
  | { t: 'createTable'; settings: unknown }
  | { t: 'joinTable'; code: string }
  | { t: 'leaveTable' }
  | { t: 'sit'; seat: number }
  | { t: 'stand' }
  | { t: 'rebuy' }
  | { t: 'sitOut'; out: boolean }
  | { t: 'act'; action: ActionType; amount?: number; hand: number }
  | { t: 'chat'; text: string }
  | { t: 'settings'; settings: unknown }
  | { t: 'run'; on: boolean }
  | { t: 'claimDaily' }
  | { t: 'ping' };

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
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
    case 'settings':
      return { t: o.t, settings: o.settings };
    case 'joinTable':
      return typeof o.code === 'string' && CODE_RE.test(o.code.toUpperCase()) ? { t: 'joinTable', code: o.code.toUpperCase() } : null;
    case 'sit':
      return isInt(o.seat) && o.seat >= 0 && o.seat < 9 ? { t: 'sit', seat: o.seat } : null;
    case 'sitOut':
      return typeof o.out === 'boolean' ? { t: 'sitOut', out: o.out } : null;
    case 'run':
      return typeof o.on === 'boolean' ? { t: 'run', on: o.on } : null;
    case 'act':
      if (!ACTIONS.has(o.action) || !isInt(o.hand)) return null;
      if (o.action === 'raise') return isInt(o.amount) && o.amount > 0 ? { t: 'act', action: 'raise', amount: o.amount, hand: o.hand } : null;
      return o.amount === undefined ? { t: 'act', action: o.action, hand: o.hand } : null;
    case 'chat':
      return typeof o.text === 'string' && o.text.length <= 1000 ? { t: 'chat', text: o.text } : null;
    case 'leaveTable':
    case 'stand':
    case 'rebuy':
    case 'claimDaily':
    case 'ping':
      return { t: o.t };
    default:
      return null;
  }
}
