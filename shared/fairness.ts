// Checkable shuffle (commit-reveal). Shared by the server (Node) and the browser (WebCrypto).
// Exact byte format: see docs/SHUFFLE-SPEC.md (Betty's spec, Dec 8 2026).
//
//   serverSeed  = 32 fresh random bytes per hand (never reused)
//   commit      = hex(SHA-256(serverSeed))            posted BEFORE client seeds are collected
//   message     = UTF-8("<tableId>|<handNumber>|")    handNumber in decimal ASCII, no padding
//                 || for each client seed in ascending seat order: uint32_be(len) || seed bytes
//   block_k     = HMAC-SHA256(key = serverSeed, data = message || uint32_be(k)), k = 0,1,2,...
//   words       = consecutive 4-byte big-endian uint32 values from block_0, block_1, ...
//   shuffle     = deck [0..51]; for i = 51 down to 1: draw v until v < floor(2^32/(i+1))*(i+1);
//                 j = v mod (i+1); swap deck[i], deck[j]
//   card id     = rank*4 + suit  (rank 0=2 .. 12=A; suit 0=c 1=d 2=h 3=s)
//
// serverSeed is revealed after the hand; anyone can recompute the deck.

export const FAIRNESS_VERSION = 'betty-v1';

export const toHex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
export function fromHex(h: string): Uint8Array {
  if (typeof h !== 'string' || h.length % 2 || /[^0-9a-f]/.test(h)) throw new Error('bad hex');
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}
const utf8 = (s: string) => new TextEncoder().encode(s);
const be32 = (n: number) => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export const CLIENT_SEED_RE = /^[0-9a-f]{32}$/; // 16 bytes from the device, hex on the wire
export const SERVER_SEED_RE = /^[0-9a-f]{64}$/;

export interface ClientSeed {
  seat: number;
  seed: string; // hex
}

/** The exact message bytes (see docs/SHUFFLE-SPEC.md). */
export function seedMessage(table: string, handNo: number, clientSeeds: ClientSeed[]): Uint8Array {
  if (!Number.isSafeInteger(handNo) || handNo < 0) throw new Error('bad hand number');
  const parts: Uint8Array[] = [utf8(`${table}|${handNo}|`)];
  for (const c of clientSeeds.slice().sort((a, b) => a.seat - b.seat)) {
    const raw = fromHex(c.seed);
    parts.push(be32(raw.length), raw);
  }
  return concat(parts);
}

type Hmac = (key: Uint8Array, msg: Uint8Array) => Uint8Array;
type HmacAsync = (key: Uint8Array, msg: Uint8Array) => Promise<Uint8Array>;

function* words(block: (counter: number) => Uint8Array) {
  for (let counter = 0; ; counter++) {
    const b = block(counter);
    for (let i = 0; i + 4 <= b.length; i += 4) yield ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  }
}

export function fisherYates(next: () => number): number[] {
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i > 0; i--) {
    const n = i + 1;
    const limit = Math.floor(4294967296 / n) * n;
    let v = next();
    while (v >= limit) v = next();
    const j = v % n;
    const t = deck[i];
    deck[i] = deck[j];
    deck[j] = t;
  }
  return deck;
}

/** Synchronous derivation (server). */
export function deriveDeck(hmac: Hmac, serverSeedHex: string, message: Uint8Array): number[] {
  const key = fromHex(serverSeedHex);
  const it = words((k) => hmac(key, concat([message, be32(k)])));
  return fisherYates(() => it.next().value as number);
}

/** Async derivation for the browser: precompute stream blocks, then shuffle. */
export async function deriveDeckAsync(hmac: HmacAsync, serverSeedHex: string, message: Uint8Array): Promise<number[]> {
  const key = fromHex(serverSeedHex);
  const blocks: Uint8Array[] = [];
  const ensure = async (n: number) => {
    while (blocks.length < n) blocks.push(await hmac(key, concat([message, be32(blocks.length)])));
  };
  await ensure(8); // 64 words; 51 draws plus rare rejections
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
  clientSeeds: ClientSeed[];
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

export interface CardOpening { pos: number; card: string; salt: string; commit: string }
export interface CardProofRecord {
  handNo: number;
  positionCommits: string[];
  openings: CardOpening[];
  dealOrder: number[];
  holes: Record<number, string[]>;
  board: string[];
}
const cardId = (name: string) => RANKS.indexOf(name[0]) * 4 + SUITS.indexOf(name[1]);
/**
 * Verify the shown cards: 52 position commitments, and every opened position's salt + card hashes to its commitment.
 * Every hole card the viewer may see (own + shown) and every dealt board card must be opened and match.
 */
export async function verifyShownCards(subtle: SubtleCrypto, r: CardProofRecord): Promise<{ ok: boolean; problems: string[] }> {
  const problems: string[] = [];
  if (!Array.isArray(r.positionCommits) || r.positionCommits.length !== 52 || r.positionCommits.some((c) => !/^[0-9a-f]{64}$/.test(c))) return { ok: false, problems: ['commitFormat'] };
  const opened = new Map<number, string>();
  for (const o of r.openings ?? []) {
    if (!Number.isInteger(o.pos) || o.pos < 0 || o.pos > 51 || !/^[0-9a-f]{32}$/.test(o.salt)) { problems.push('openingFormat'); continue; }
    const id = cardId(o.card);
    if (id < 0 || o.card.length !== 2) { problems.push('cardFormat:' + o.pos); continue; }
    const data = new Uint8Array([...fromHex(o.salt), id, o.pos]);
    const h = toHex(new Uint8Array(await subtle.digest('SHA-256', data as BufferSource)));
    if (h !== r.positionCommits[o.pos] || o.commit !== h) problems.push('cardCommitMismatch:' + o.pos);
    opened.set(o.pos, o.card);
  }
  const n = r.dealOrder.length;
  r.dealOrder.forEach((seat, i) => {
    const want = r.holes[seat];
    if (!want) return;
    if (opened.get(i) !== want[0] || opened.get(i + n) !== want[1]) problems.push('holeMismatch:' + seat);
  });
  const pos = [2 * n + 1, 2 * n + 2, 2 * n + 3, 2 * n + 5, 2 * n + 7];
  r.board.forEach((c, i) => { if (opened.get(pos[i]) !== c) problems.push('boardMismatch:' + i); });
  return { ok: problems.length === 0, problems };
}
