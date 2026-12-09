/*! QR Code generator (ISO/IEC 18004) for this app: no dependency, no network, no canvas.
 *  Byte mode only, error-correction level M, versions 1-10 (up to 213 bytes). The smallest version that fits is
 *  chosen automatically. Input that does not fit returns null (fail closed: callers show no QR at all).
 *  Render with qrPath()/qrSvg(): dark modules on white with the 4-module quiet zone the standard asks for.
 *
 *  Provenance (be exact about it): this file was written for this app, with these parts ADAPTED from
 *  qrcode-generator 1.4.4 (MIT), Copyright (c) 2009 Kazuhiko Arase, https://github.com/kazuhikoarase/qrcode-generator
 *  (qrcode.js): (1) the zig-zag data placement in place() (mapData, qrcode.js:216-265), (2) the format-information
 *  module placement in place() (setupTypeInfo, qrcode.js:179-212) and (3) the version-information module placement in
 *  baseMatrix() (setupTypeNumber, qrcode.js:164-177). The MIT license text is in licenses/qrcode-generator-1.4.4-MIT.txt
 *  and must stay with this file. Everything else (GF(256) and Reed-Solomon, bitstream, block interleaving, penalty
 *  scoring, version pick, SVG output) is our own code written from ISO/IEC 18004; the block, alignment and BCH tables
 *  and the eight mask formulas are standard published constants of that specification.
 *
 *  qrcode-generator 1.4.4 license (kept here because parts of this file are adapted from it):
 *  Copyright (c) 2009 Kazuhiko Arase
 *
 *  Permission is hereby granted, free of charge, to any person obtaining a copy of
 *  this software and associated documentation files (the "Software"), to deal in
 *  the Software without restriction, including without limitation the rights to
 *  use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
 *  the Software, and to permit persons to whom the Software is furnished to do so,
 *  subject to the following conditions:
 *
 *  The above copyright notice and this permission notice shall be included in all
 *  copies or substantial portions of the Software.
 *
 *  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 *  IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
 *  FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
 *  COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
 *  IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
 *  CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */

export const QR_MIN_VERSION = 1;
export const QR_MAX_VERSION = 10;
export const QR_QUIET_ZONE = 4;

// Level M block structure per version: [EC codewords per block, group-1 blocks, group-1 data codewords, group-2 blocks, group-2 data codewords]
const BLOCKS_M: Record<number, [number, number, number, number, number]> = {
  1: [10, 1, 16, 0, 0],
  2: [16, 1, 28, 0, 0],
  3: [26, 1, 44, 0, 0],
  4: [18, 2, 32, 0, 0],
  5: [24, 2, 43, 0, 0],
  6: [16, 4, 27, 0, 0],
  7: [18, 4, 31, 0, 0],
  8: [22, 2, 38, 2, 39],
  9: [22, 3, 36, 2, 37],
  10: [26, 4, 43, 1, 44],
};
// Alignment pattern centre coordinates (rows and columns), versions 2-10.
const ALIGN: Record<number, number[]> = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] };

const dataCount = (v: number) => {
  const [, n1, d1, n2, d2] = BLOCKS_M[v];
  return n1 * d1 + n2 * d2;
};
const countBits = (v: number) => (v < 10 ? 8 : 16); // character-count field length in byte mode

/** Byte-mode capacity at level M for each version (4 mode bits + count field + 8 bits per byte must fit the data codewords). */
export const BYTE_CAPACITY_M: Record<number, number> = {};
for (let v = QR_MIN_VERSION; v <= QR_MAX_VERSION; v++) BYTE_CAPACITY_M[v] = Math.floor((dataCount(v) * 8 - 4 - countBits(v)) / 8);

/** Smallest version (1-10) that holds this many bytes, or null when it does not fit or the length is 0. */
export function pickVersion(byteLen: number): number | null {
  if (!Number.isInteger(byteLen) || byteLen < 1) return null;
  for (let v = QR_MIN_VERSION; v <= QR_MAX_VERSION; v++) if (byteLen <= BYTE_CAPACITY_M[v]) return v;
  return null;
}

// ---- GF(256), primitive polynomial x^8+x^4+x^3+x^2+1 (0x11D) ----
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
export function gfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
}

/** Reed-Solomon: the ecLen error-correction codewords for `data` (polynomial remainder by prod(x - alpha^i), i = 0..ecLen-1). */
export function rsEncode(data: number[], ecLen: number): number[] {
  let gen = [1];
  for (let i = 0; i < ecLen; i++) {
    const next = new Array(gen.length + 1).fill(0);
    for (let j = 0; j < gen.length; j++) {
      next[j] ^= gen[j];
      next[j + 1] ^= gfMul(gen[j], EXP[i]);
    }
    gen = next;
  }
  const rem = new Array(ecLen).fill(0);
  for (const d of data) {
    const f = d ^ rem[0];
    rem.shift();
    rem.push(0);
    if (f !== 0) for (let j = 0; j < ecLen; j++) rem[j] ^= gfMul(gen[j + 1], f);
  }
  return rem;
}

// ---- format and version information (BCH) ----
/** 15 format bits for error-correction level M (bits 00) and the given mask (0-7): BCH(15,5), then XOR 0x5412. */
export function formatBits(mask: number): number {
  const data = (0b00 << 3) | mask;
  let r = data << 10;
  for (let i = 4; i >= 0; i--) if ((r >> (i + 10)) & 1) r ^= 0x537 << i;
  return ((data << 10) | r) ^ 0x5412;
}
/** 18 version bits for versions 7 and up: BCH(18,6) with generator 0x1F25. */
export function versionBits(version: number): number {
  let r = version << 12;
  for (let i = 5; i >= 0; i--) if ((r >> (i + 12)) & 1) r ^= 0x1f25 << i;
  return (version << 12) | r;
}

// ---- data codewords ----
/** Byte-mode bitstream (mode 0100, count, bytes, terminator, byte padding, 0xEC/0x11 pad codewords) for the version. */
export function dataCodewords(bytes: Uint8Array, version: number): number[] {
  const cap = dataCount(version);
  const bits: number[] = [];
  const put = (value: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((value >> i) & 1);
  };
  put(0b0100, 4);
  put(bytes.length, countBits(version));
  for (const b of bytes) put(b, 8);
  if (bits.length > cap * 8) throw new Error('qr: data does not fit this version');
  put(0, Math.min(4, cap * 8 - bits.length)); // terminator
  while (bits.length % 8) bits.push(0);
  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let i = 0; out.length < cap; i++) out.push(i % 2 === 0 ? 0xec : 0x11);
  return out;
}

/** Splits into blocks, appends RS codewords per block, and interleaves (data column-wise across blocks, then EC). */
function interleave(data: number[], version: number): number[] {
  const [ec, n1, d1, n2, d2] = BLOCKS_M[version];
  const blocks: { data: number[]; ec: number[] }[] = [];
  let p = 0;
  for (let i = 0; i < n1 + n2; i++) {
    const len = i < n1 ? d1 : d2;
    const d = data.slice(p, p + len);
    p += len;
    blocks.push({ data: d, ec: rsEncode(d, ec) });
  }
  const out: number[] = [];
  for (let i = 0; i < Math.max(d1, d2); i++) for (const b of blocks) if (i < b.data.length) out.push(b.data[i]);
  for (let i = 0; i < ec; i++) for (const b of blocks) out.push(b.ec[i]);
  return out;
}

// ---- matrix ----
type Cell = boolean | null; // null = not yet assigned (data area)
function baseMatrix(version: number): Cell[][] {
  const n = 17 + 4 * version;
  const m: Cell[][] = Array.from({ length: n }, () => new Array<Cell>(n).fill(null));
  const set = (r: number, c: number, v: boolean) => {
    if (r >= 0 && r < n && c >= 0 && c < n) m[r][c] = v;
  };
  // finder patterns with their light separators
  for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    for (let r = -1; r <= 7; r++)
      for (let c = -1; c <= 7; c++) {
        const inside = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const dark = inside && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        set(r0 + r, c0 + c, dark);
      }
  }
  // alignment patterns (not where they would touch a finder)
  const pos = ALIGN[version];
  for (const r of pos)
    for (const c of pos) {
      if ((r === 6 && c === 6) || (r === 6 && c === pos[pos.length - 1]) || (r === pos[pos.length - 1] && c === 6)) continue;
      for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) set(r + i, c + j, Math.max(Math.abs(i), Math.abs(j)) !== 1);
    }
  // timing patterns
  for (let i = 8; i < n - 8; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  // reserve the format areas (filled per mask) and the always-dark module
  for (let i = 0; i < 9; i++) {
    if (i === 6) continue; // row/column 6 is the timing pattern
    set(8, i, false);
    set(i, 8, false);
  }
  for (let i = 0; i < 8; i++) {
    set(8, n - 1 - i, false);
    set(n - 1 - i, 8, false);
  }
  set(n - 8, 8, true);
  // version information (versions 7+), two 6x3 blocks; placement ADAPTED from qrcode-generator 1.4.4 setupTypeNumber (MIT, (c) 2009 Kazuhiko Arase)
  if (version >= 7) {
    const vb = versionBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = ((vb >> i) & 1) === 1;
      set(Math.floor(i / 3), (i % 3) + n - 11, bit);
      set((i % 3) + n - 11, Math.floor(i / 3), bit);
    }
  }
  return m;
}

const MASKS: ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

// ADAPTED from qrcode-generator 1.4.4 (MIT, Copyright (c) 2009 Kazuhiko Arase): the data placement loop below follows
// mapData (qrcode.js:216-265) and the format-information placement follows setupTypeInfo (qrcode.js:179-212),
// including its index arithmetic. See the header and licenses/qrcode-generator-1.4.4-MIT.txt.
function place(base: Cell[][], codewords: number[], mask: number, version: number): boolean[][] {
  const n = base.length;
  const m = base.map((row) => row.slice());
  // data bits in the standard zig-zag, two columns at a time from the bottom right, skipping the timing column
  let inc = -1, row = n - 1, bitIndex = 7, byteIndex = 0;
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (;;) {
      for (let c = 0; c < 2; c++) {
        if (m[row][col - c] === null) {
          let dark = byteIndex < codewords.length && ((codewords[byteIndex] >>> bitIndex) & 1) === 1;
          if (MASKS[mask](row, col - c)) dark = !dark;
          m[row][col - c] = dark;
          if (--bitIndex === -1) {
            byteIndex++;
            bitIndex = 7;
          }
        }
      }
      row += inc;
      if (row < 0 || row >= n) {
        row -= inc;
        inc = -inc;
        break;
      }
    }
  }
  // format information, both copies
  const fb = formatBits(mask);
  for (let i = 0; i < 15; i++) {
    const bit = ((fb >> i) & 1) === 1;
    m[i < 6 ? i : i < 8 ? i + 1 : n - 15 + i][8] = bit;
    m[8][i < 8 ? n - i - 1 : i < 9 ? 15 - i : 15 - i - 1] = bit;
  }
  void version;
  return m as boolean[][];
}

/** Mask penalty (ISO 18004): runs of 5+ (3 + extra), 2x2 blocks (3 each), 1:1:3:1:1 finder-like patterns (40 each), dark/light balance (10 per 5%). */
export function maskPenalty(m: boolean[][]): number {
  const n = m.length;
  let p = 0;
  for (let dir = 0; dir < 2; dir++) {
    for (let i = 0; i < n; i++) {
      const get = (j: number) => (dir === 0 ? m[i][j] : m[j][i]);
      let run = 1;
      for (let j = 1; j <= n; j++) {
        if (j < n && get(j) === get(j - 1)) run++;
        else {
          if (run >= 5) p += 3 + (run - 5);
          run = 1;
        }
      }
      for (let j = 0; j + 11 <= n; j++) {
        let a = true, b = true;
        for (let k = 0; k < 11; k++) {
          const v = get(j + k);
          if (v !== P1[k]) a = false;
          if (v !== P2[k]) b = false;
        }
        if (a) p += 40;
        if (b) p += 40;
      }
    }
  }
  let dark = 0;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      if (m[i][j]) dark++;
      if (i + 1 < n && j + 1 < n && m[i][j] === m[i][j + 1] && m[i][j] === m[i + 1][j] && m[i][j] === m[i + 1][j + 1]) p += 3;
    }
  p += 10 * Math.floor((Math.abs(2 * dark - n * n) * 10) / (n * n));
  return p;
}
const P1 = [true, false, true, true, true, false, true, false, false, false, false];
const P2 = [false, false, false, false, true, false, true, true, true, false, true];

export type QrCode = { version: number; size: number; mask: number; penalty: number; modules: boolean[][] };

/** Encodes text (UTF-8, byte mode, level M). Returns null when it is empty or longer than 213 bytes. `mask` forces a mask (tests). */
export function qrEncode(text: string, opts: { mask?: number } = {}): QrCode | null {
  if (typeof text !== 'string' || text.length === 0 || text.length > BYTE_CAPACITY_M[QR_MAX_VERSION]) return null; // UTF-8 bytes >= characters, so more chars than the capacity can never fit
  const forced = opts.mask;
  if (forced !== undefined && !(Number.isInteger(forced) && forced >= 0 && forced <= 7)) return null;
  const bytes = new TextEncoder().encode(text);
  const version = pickVersion(bytes.length);
  if (version === null) return null;
  const codewords = interleave(dataCodewords(bytes, version), version);
  const base = baseMatrix(version);
  let best: QrCode | null = null;
  for (let mask = 0; mask < 8; mask++) {
    if (forced !== undefined && mask !== forced) continue;
    const modules = place(base, codewords, mask, version);
    const penalty = maskPenalty(modules);
    if (best === null || penalty < best.penalty) best = { version, size: modules.length, mask, penalty, modules };
  }
  return best;
}

/** SVG path data: one unit square per dark module, offset by the quiet zone. */
export function qrPath(q: QrCode): string {
  let d = '';
  for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) if (q.modules[y][x]) d += `M${x + QR_QUIET_ZONE} ${y + QR_QUIET_ZONE}h1v1h-1z`;
  return d;
}
/** Side length in modules including the quiet zone. */
export const qrTotal = (q: QrCode) => q.size + 2 * QR_QUIET_ZONE;

/** Standalone SVG: white background including the quiet zone, dark modules, attributes only (no style, script or external reference). */
export function qrSvg(q: QrCode): string {
  const t = qrTotal(q);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${t} ${t}" shape-rendering="crispEdges" role="img"><rect width="${t}" height="${t}" fill="#fff"/><path fill="#000" d="${qrPath(q)}"/></svg>`;
}
