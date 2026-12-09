// Checkable shuffle (commit-reveal). Shared by the server (Node) and the browser (WebCrypto).
//
//   commit      = SHA-256(serverSeed)                    shown before the hand
//   message     = "poker-v1|" + table + "|" + handNo + "|" + "seat:clientSeed,..." (seat order)
//   handSeed    = HMAC-SHA256(key = serverSeed, message)
//   stream      = HMAC-SHA256(key = handSeed, "deck|" + counter)  for counter = 0,1,2,...
//   randInt(n)  = 32-bit words from the stream with rejection sampling (no modulo bias)
//   deck        = Fisher-Yates over [0..51] using randInt  (card = rank*4 + suit, see cards.ts)
//
// serverSeed is revealed after the hand; anyone can recompute the deck.

export const FAIRNESS_VERSION = 'poker-v1';

export const toHex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
export function fromHex(h: string): Uint8Array {
  if (typeof h !== 'string' || h.length % 2 || /[^0-9a-f]/.test(h)) throw new Error('bad hex');
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}
const utf8 = (s: string) => new TextEncoder().encode(s);

export const CLIENT_SEED_RE = /^[0-9a-f]{32}$/;
export const SERVER_SEED_RE = /^[0-9a-f]{64}$/;

export function seedMessage(table: string, handNo: number, clientSeeds: { seat: number; seed: string }[]): string {
  const parts = clientSeeds.slice().sort((a, b) => a.seat - b.seat).map((c) => `${c.seat}:${c.seed}`);
  return `${FAIRNESS_VERSION}|${table}|${handNo}|${parts.join(',')}`;
}

type Hmac = (key: Uint8Array, msg: Uint8Array) => Uint8Array;
type HmacAsync = (key: Uint8Array, msg: Uint8Array) => Promise<Uint8Array>;

function* words(block: (counter: number) => Uint8Array) {
  for (let counter = 0; ; counter++) {
    const b = block(counter);
    for (let i = 0; i + 4 <= b.length; i += 4) yield ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  }
}

function fisherYates(next: () => number): number[] {
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i > 0; i--) {
    const n = i + 1;
    const limit = Math.floor(4294967296 / n) * n;
    let w = next();
    while (w >= limit) w = next();
    const j = w % n;
    const t = deck[i];
    deck[i] = deck[j];
    deck[j] = t;
  }
  return deck;
}

/** Synchronous derivation (server). */
export function deriveDeck(hmac: Hmac, serverSeedHex: string, message: string): number[] {
  const handSeed = hmac(fromHex(serverSeedHex), utf8(message));
  const it = words((c) => hmac(handSeed, utf8('deck|' + c)));
  return fisherYates(() => it.next().value as number);
}

/** Async derivation for the browser: precompute enough stream blocks, then shuffle. */
export async function deriveDeckAsync(hmac: HmacAsync, serverSeedHex: string, message: string): Promise<number[]> {
  const handSeed = await hmac(fromHex(serverSeedHex), utf8(message));
  const blocks: Uint8Array[] = [];
  // 51 draws need at most a few extra words for rejection; 8 blocks = 64 words. Extend if needed.
  const ensure = async (n: number) => {
    while (blocks.length < n) blocks.push(await hmac(handSeed, utf8('deck|' + blocks.length)));
  };
  await ensure(8);
  for (;;) {
    try {
      const it = words((c) => {
        if (c >= blocks.length) throw new RangeError('more');
        return blocks[c];
      });
      return fisherYates(() => it.next().value as number);
    } catch (e) {
      if (!(e instanceof RangeError)) throw e;
      await ensure(blocks.length + 8);
    }
  }
}

export function webCryptoHmac(subtle: SubtleCrypto): HmacAsync {
  return async (key, msg) => {
    const k = await subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await subtle.sign('HMAC', k, msg as BufferSource));
  };
}

export async function sha256HexAsync(subtle: SubtleCrypto, hex: string): Promise<string> {
  return toHex(new Uint8Array(await subtle.digest('SHA-256', fromHex(hex) as BufferSource)));
}

export interface FairnessRecord {
  table: string;
  handNo: number;
  commit: string;
  serverSeed: string;
  clientSeeds: { seat: number; seed: string }[];
  dealOrder: number[]; // seats in the order they were dealt (left of button first)
  holes: Record<number, string[]>; // cards the viewer is allowed to check (own + shown)
  board: string[];
}

const RANKS = '23456789TJQKA';
const SUITS = 'cdhs';
export const cardName = (c: number) => RANKS[c >> 2] + SUITS[c & 3];

/**
 * Verify in the browser: commit matches the seed, and the rebuilt deck produces the same
 * hole cards and board that were dealt. Returns a list of problems (empty = verified).
 */
export async function verifyHand(subtle: SubtleCrypto, r: FairnessRecord): Promise<{ ok: boolean; problems: string[]; deck: string[] }> {
  const problems: string[] = [];
  if (!SERVER_SEED_RE.test(r.serverSeed)) return { ok: false, problems: ['seedFormat'], deck: [] };
  if ((await sha256HexAsync(subtle, r.serverSeed)) !== r.commit) problems.push('commitMismatch');
  const deck = (await deriveDeckAsync(webCryptoHmac(subtle), r.serverSeed, seedMessage(r.table, r.handNo, r.clientSeeds))).map(cardName);
  const n = r.dealOrder.length;
  r.dealOrder.forEach((seat, i) => {
    const want = r.holes[seat];
    if (!want) return;
    if (want[0] !== deck[i] || want[1] !== deck[i + n]) problems.push('holeMismatch:' + seat);
  });
  // after 2n hole cards: burn, flop x3, burn, turn, burn, river
  const pos = [2 * n + 1, 2 * n + 2, 2 * n + 3, 2 * n + 5, 2 * n + 7];
  r.board.forEach((c, i) => {
    if (deck[pos[i]] !== c) problems.push('boardMismatch:' + i);
  });
  return { ok: problems.length === 0, problems, deck };
}
