// Host table settings and their validation. Shared limits live here only.
export interface TableSettings {
  smallBlind: number;
  bigBlind: number;
  startingStack: number;
  maxSeats: number;
  turnSeconds: number;
}

export const LIMITS = {
  minSeats: 2,
  maxSeats: 9,
  minTurn: 10,
  maxTurn: 120,
  minStack: 100,
  maxStack: 10000,
  minBlind: 1,
} as const;

export const DEFAULT_SETTINGS: TableSettings = {
  smallBlind: 25,
  bigBlind: 50,
  startingStack: 5000,
  maxSeats: 9,
  turnSeconds: 30,
};

const int = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);

/** Returns validated settings or an error code. Unknown keys are rejected (fail closed). */
export function validateSettings(input: unknown): { ok: true; value: TableSettings } | { ok: false; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'badSettings' };
  const o = input as Record<string, unknown>;
  const keys = Object.keys(o);
  const allowed = ['smallBlind', 'bigBlind', 'startingStack', 'maxSeats', 'turnSeconds'];
  if (keys.length !== allowed.length || !keys.every((k) => allowed.includes(k))) return { ok: false, error: 'badSettings' };
  const { smallBlind, bigBlind, startingStack, maxSeats, turnSeconds } = o;
  if (!int(smallBlind) || !int(bigBlind) || !int(startingStack) || !int(maxSeats) || !int(turnSeconds)) return { ok: false, error: 'badSettings' };
  if (smallBlind < LIMITS.minBlind || bigBlind < smallBlind) return { ok: false, error: 'badBlinds' };
  if (startingStack < LIMITS.minStack || startingStack > LIMITS.maxStack) return { ok: false, error: 'badStack' };
  if (bigBlind * 10 > startingStack) return { ok: false, error: 'blindsTooBig' };
  if (maxSeats < LIMITS.minSeats || maxSeats > LIMITS.maxSeats) return { ok: false, error: 'badSeats' };
  if (turnSeconds < LIMITS.minTurn || turnSeconds > LIMITS.maxTurn) return { ok: false, error: 'badTimer' };
  return { ok: true, value: { smallBlind, bigBlind, startingStack, maxSeats, turnSeconds } };
}
