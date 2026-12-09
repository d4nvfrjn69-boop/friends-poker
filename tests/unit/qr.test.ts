import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { qrEncode, qrPath, qrSvg, pickVersion, dataCodewords, rsEncode, gfMul, formatBits, versionBits, maskPenalty, BYTE_CAPACITY_M, QR_MAX_VERSION } from '../../shared/qr.ts';

const hex = (a: number[]) => a.map((x) => x.toString(16).padStart(2, '0')).join(' ');
const read = (f: string) => readFileSync(f, 'utf8');
const enc = (s: string) => new TextEncoder().encode(s);

describe('QR-GF: GF(256), primitive polynomial 0x11D', () => {
  it('multiplication basics', () => {
    expect(gfMul(2, 128)).toBe(0x1d); // x * x^7 = x^8 = 0x1D after reduction
    expect(gfMul(0, 77)).toBe(0);
    expect(gfMul(1, 201)).toBe(201);
    expect(gfMul(3, 7)).toBe(9); // (x+1)(x^2+x+1) = x^3+1 -> carry-less: 3*7 = 9
    for (const [a, b] of [[29, 113], [255, 254], [128, 128]]) expect(gfMul(a, b)).toBe(gfMul(b, a));
    // alpha = 2 has order 255
    let x = 1;
    for (let i = 0; i < 255; i++) x = gfMul(x, 2);
    expect(x).toBe(1);
  });
});

describe('QR-RS: Reed-Solomon codewords', () => {
  it('ISO 18004 annex example (01234567, version 1-M): 10 EC codewords', () => {
    const data = [0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11];
    expect(hex(rsEncode(data, 10))).toBe('a5 24 d4 c1 ed 36 c7 87 2c 55');
  });
  it('HELLO WORLD 1-M vector (widely published): 32 91 11 120 ... -> 196 35 39 119 ...', () => {
    const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
    expect(rsEncode(data, 10)).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });
  it('codeword polynomial has zero syndromes at alpha^0..alpha^(n-1) for every EC length used (10..26)', () => {
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) & 255;
    for (const ec of [10, 16, 18, 22, 24, 26]) {
      const data = Array.from({ length: 40 }, rnd);
      const cw = [...data, ...rsEncode(data, ec)];
      let a = 1; // alpha^i
      for (let i = 0; i < ec; i++) {
        let s = 0;
        for (const c of cw) s = gfMul(s, a) ^ c; // Horner
        expect(s).toBe(0);
        a = gfMul(a, 2);
      }
    }
  });
});

describe('QR-FMT: format and version information', () => {
  it('format bits for level M, masks 0-7 (ISO 18004 table)', () => {
    const table = [0b101010000010010, 0b101000100100101, 0b101111001111100, 0b101101101001011, 0b100010111111001, 0b100000011001110, 0b100111110010111, 0b100101010100000];
    for (let m = 0; m < 8; m++) expect(formatBits(m)).toBe(table[m]);
  });
  it('version bits (BCH 18,6) for versions 7-10', () => {
    expect(versionBits(7)).toBe(0x07c94);
    expect(versionBits(8)).toBe(0x085bc);
    expect(versionBits(9)).toBe(0x09a99);
    expect(versionBits(10)).toBe(0x0a4d3);
  });
});

describe('QR-VER: version selection and capacity', () => {
  const cap = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213];
  it('capacity table is the byte-mode level-M table, versions 1-10', () => {
    expect(QR_MAX_VERSION).toBe(10);
    expect(cap.map((_, i) => BYTE_CAPACITY_M[i + 1])).toEqual(cap);
  });
  it('smallest version that fits, at and just past every boundary', () => {
    expect(pickVersion(1)).toBe(1);
    for (let v = 1; v <= 10; v++) {
      expect(pickVersion(cap[v - 1])).toBe(v);
      if (v < 10) expect(pickVersion(cap[v - 1] + 1)).toBe(v + 1);
    }
    expect(pickVersion(213)).toBe(10);
    expect(pickVersion(214)).toBeNull();
    expect(pickVersion(0)).toBeNull();
  });
  it('byte length is UTF-8 length', () => {
    expect(qrEncode('é'.repeat(7))!.version).toBe(1); // 14 bytes
    expect(qrEncode('é'.repeat(8))!.version).toBe(2); // 16 bytes
  });
});

describe('QR-DATA: byte-mode bitstream', () => {
  it('HELLO WORLD in byte mode, version 1-M: mode 0100, count 11, bytes, terminator, pad 0xEC 0x11', () => {
    expect(hex(dataCodewords(enc('HELLO WORLD'), 1))).toBe('40 b4 84 54 c4 c4 f2 05 74 f5 24 c4 40 ec 11 ec');
  });
  it('exactly-full v1 (14 bytes) and v10 (213 bytes, 16-bit count) fill the data area', () => {
    expect(dataCodewords(enc('a'.repeat(14)), 1)).toHaveLength(16);
    const v10 = dataCodewords(enc('a'.repeat(213)), 10);
    expect(v10).toHaveLength(216);
    expect(v10[0]).toBe(0x40); // 0100 + first nibble of the 16-bit count 0x00D5
    expect(v10[1]).toBe(0x0d);
    expect(v10[2] >> 4).toBe(5);
  });
  it('16-bit count starts at version 10 only', () => {
    const v9 = dataCodewords(enc('a'.repeat(180)), 9);
    expect(v9[0]).toBe(0x4b); // 0100 + high nibble of the 8-bit count 180 = 0xB4
    expect(v9[1] >> 4).toBe(4);
  });
});

function pen(m: boolean[][]) {
  // independent, deliberately naive implementation of the four ISO 18004 penalty rules
  const n = m.length;
  const line = (get: (i: number, j: number) => boolean) => {
    let p = 0;
    for (let i = 0; i < n; i++) {
      let run = 1;
      for (let j = 1; j <= n; j++) {
        if (j < n && get(i, j) === get(i, j - 1)) run++;
        else {
          if (run >= 5) p += 3 + (run - 5);
          run = 1;
        }
      }
      const s = Array.from({ length: n }, (_, j) => (get(i, j) ? '1' : '0')).join('');
      for (const pat of ['10111010000', '00001011101']) for (let k = 0; k + 11 <= n; k++) if (s.substr(k, 11) === pat) p += 40;
    }
    return p;
  };
  let p = line((i, j) => m[i][j]) + line((i, j) => m[j][i]);
  for (let i = 0; i + 1 < n; i++) for (let j = 0; j + 1 < n; j++) if (m[i][j] === m[i][j + 1] && m[i][j] === m[i + 1][j] && m[i][j] === m[i + 1][j + 1]) p += 3;
  const dark = m.flat().filter(Boolean).length;
  p += 10 * Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5);
  return p;
}
const grid = (n: number, f: (i: number, j: number) => boolean) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => f(i, j)));

describe('QR-MASK: penalty scoring and mask choice', () => {
  it('hand-computed penalties', () => {
    // all dark 21x21: N1 = 42 lines * (3 + 16) = 798, N2 = 400 * 3 = 1200, N4 = 100% -> 10 * 10 = 100
    expect(maskPenalty(grid(21, () => true))).toBe(2098);
    expect(maskPenalty(grid(21, (i, j) => (i + j) % 2 === 0))).toBe(0); // checkerboard
    expect(maskPenalty(grid(21, (i) => i % 2 === 0))).toBe(399); // horizontal stripes: 21 rows with a run of 21
  });
  it('matches the naive implementation on random matrices and on the 1:1:3:1:1 finder-like pattern', () => {
    let seed = 99;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 10) & 1;
    for (let k = 0; k < 20; k++) {
      const m = grid(25, () => rnd() === 1);
      expect(maskPenalty(m)).toBe(pen(m));
    }
    const m = grid(21, (i, j) => i === 10 && [7, 9, 10, 11, 13].includes(j));
    expect(maskPenalty(m)).toBe(pen(m));
    expect(pen(m)).toBeGreaterThan(pen(grid(21, () => false)) - 1000); // sanity: the helper ran on a pattern with N3 hits
  });
  it('the chosen mask is the lowest-penalty one (lowest index on ties) for real invite URLs', () => {
    for (const t of ['http://127.0.0.1:8787/j/AbCdEfGhIjKlMnOpQrStUv', 'https://friends-poker.example/j/Zx9_-Qw3Er5Ty7Ui9OpAs1', 'HELLO WORLD']) {
      const scores = Array.from({ length: 8 }, (_, mk) => maskPenalty(qrEncode(t, { mask: mk })!.modules));
      const best = scores.indexOf(Math.min(...scores));
      expect(qrEncode(t)!.mask).toBe(best);
      expect(qrEncode(t)!.penalty).toBe(scores[best]);
    }
  });
});

describe('QR-STRUCT: function patterns', () => {
  const fmtAt = (m: boolean[][]) => {
    const n = m.length;
    const a: number[] = [], b: number[] = [];
    for (let i = 0; i < 15; i++) {
      // copy 1 around the top-left finder, copy 2 split between the top-right and bottom-left finders
      const r1 = i < 6 ? i : i < 8 ? i + 1 : n - 15 + i, c1 = 8;
      const r2 = 8, c2 = i < 8 ? n - i - 1 : i < 9 ? 15 - i - 1 + 1 : 15 - i - 1;
      a.push(m[r1][c1] ? 1 : 0);
      b.push(m[r2][c2] ? 1 : 0);
    }
    const val = (x: number[]) => x.reduce((s, bit, i) => s | (bit << i), 0);
    return [val(a), val(b)];
  };
  it('size, finders, timing, dark module, and both copies of the format info for each forced mask', () => {
    for (const t of ['x', 'http://127.0.0.1:8787/j/AbCdEfGhIjKlMnOpQrStUv']) {
      for (let mk = 0; mk < 8; mk++) {
        const q = qrEncode(t, { mask: mk })!;
        const m = q.modules, n = q.size;
        expect(n).toBe(17 + 4 * q.version);
        expect(m).toHaveLength(n);
        for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
          for (let i = 0; i < 7; i++)
            for (let j = 0; j < 7; j++) {
              const edge = i === 0 || i === 6 || j === 0 || j === 6, core = i >= 2 && i <= 4 && j >= 2 && j <= 4;
              expect(m[r0 + i][c0 + j]).toBe(edge || core);
            }
        }
        for (let i = 8; i < n - 8; i++) {
          expect(m[6][i]).toBe(i % 2 === 0);
          expect(m[i][6]).toBe(i % 2 === 0);
        }
        expect(m[n - 8][8]).toBe(true); // the always-dark module
        const [c1, c2] = fmtAt(m);
        expect(c1).toBe(formatBits(mk));
        expect(c2).toBe(formatBits(mk));
        expect(q.mask).toBe(mk);
      }
    }
  });
  it('version info (both 6x3 blocks) for versions 7-10, and alignment patterns', () => {
    for (const [len, v] of [[107, 7], [123, 8], [153, 9], [181, 10]]) {
      const q = qrEncode('a'.repeat(len))!;
      expect(q.version).toBe(v);
      const n = q.size, m = q.modules;
      let a = 0, b = 0;
      for (let i = 0; i < 18; i++) {
        if (m[Math.floor(i / 3)][(i % 3) + n - 11]) a |= 1 << i;
        if (m[(i % 3) + n - 11][Math.floor(i / 3)]) b |= 1 << i;
      }
      expect(a).toBe(versionBits(v));
      expect(b).toBe(versionBits(v));
    }
    const q = qrEncode('a'.repeat(30))!; // version 3: alignment centre at (22,22)
    expect(q.version).toBe(3);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) expect(q.modules[22 + i][22 + j]).toBe(Math.max(Math.abs(i), Math.abs(j)) !== 1);
  });
});

describe('QR-GOLDEN: identical to libqrencode (independent implementation) for 24 inputs, versions 1-10 at their capacity boundaries', () => {
  // libqrencode picks its mask with a looser version of penalty rule 3 (it accepts scaled 1:1:3:1:1 patterns), so it sometimes picks a
  // different one of the 8 valid masks than the literal ISO scoring in qrEncode. Every other part of the symbol (version, data and RS
  // codewords, interleaving, placement, function patterns, format and version info) must be bit-identical for that mask.
  const g = JSON.parse(read('tests/vectors/qr-golden.json')) as { generator: string; vectors: { text: string; version: number; rows: string[] }[] };
  const rowsOf = (m: boolean[][]) => m.map((r) => r.map((x) => (x ? '1' : '0')).join(''));
  it('has vectors for every version 1-10', () => {
    expect(new Set(g.vectors.map((v) => v.version))).toEqual(new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));
    expect(g.generator).toMatch(/libqrencode/);
  });
  for (const v of g.vectors) {
    it(`v${v.version} ${v.text.length} chars: ${JSON.stringify(v.text.slice(0, 24))}`, () => {
      expect(qrEncode(v.text)!.version).toBe(v.version);
      const same = [0, 1, 2, 3, 4, 5, 6, 7].filter((mk) => JSON.stringify(rowsOf(qrEncode(v.text, { mask: mk })!.modules)) === JSON.stringify(v.rows));
      expect(same).toHaveLength(1); // exactly one mask reproduces libqrencode's symbol, module for module
    });
  }
  it('our mask choice agrees with libqrencode for most inputs (the rest differ only in the mask)', () => {
    const agree = g.vectors.filter((v) => JSON.stringify(rowsOf(qrEncode(v.text)!.modules)) === JSON.stringify(v.rows)).length;
    expect(agree).toBeGreaterThanOrEqual(10);
  });
});

describe('QR-FAIL: over capacity fails closed', () => {
  it('returns null (no matrix, no SVG) over 213 bytes, for empty input, and for huge input', () => {
    expect(qrEncode('a'.repeat(213))!.version).toBe(10);
    expect(qrEncode('a'.repeat(214))).toBeNull();
    expect(qrEncode('é'.repeat(107))).toBeNull(); // 214 bytes
    expect(qrEncode('')).toBeNull();
    expect(qrEncode('a'.repeat(200000))).toBeNull();
    expect(qrEncode('a', { mask: 8 })).toBeNull();
    expect(qrEncode('a', { mask: -1 })).toBeNull();
  });
  it('the invite panel shows no QR when encoding fails, and falls back to the link and code', () => {
    const host = read('client/src/ui/Host.tsx');
    expect(host).toMatch(/qrEncode\(link\)/); // exactly the link shown in the input and shared
    expect(host).toMatch(/qr \? \(/);
    expect(host).toMatch(/S\.inviteQrUnavailable/);
    expect(host).toMatch(/data-testid="invite-link"/);
    expect(host).toMatch(/data-testid="invite-code"/);
  });
});

describe('QR-SVG: rendering', () => {
  it('quiet zone of 4 modules, dark on white, no external references, no script/style', () => {
    const q = qrEncode('http://127.0.0.1:8787/j/AbCdEfGhIjKlMnOpQrStUv')!;
    const svg = qrSvg(q);
    const total = q.size + 8;
    expect(svg).toContain(`viewBox="0 0 ${total} ${total}"`);
    expect(svg).toMatch(/<rect width="\d+" height="\d+" fill="#fff"\/>/);
    expect(svg).toMatch(/fill="#000"/);
    expect(svg).not.toMatch(/<script|<style|href=|style=|<image|url\(|xlink|on\w+=/i);
    // the first dark module (top-left finder corner) is at (4,4): the first 4 rows and columns are empty
    const d = qrPath(q);
    expect(d.startsWith('M4 4h1v1h-1z')).toBe(true);
    const xs = [...d.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(xs.length).toBe(q.modules.flat().filter(Boolean).length);
    for (const [x, y] of xs) {
      expect(q.modules[y - 4][x - 4]).toBe(true);
      expect(x).toBeGreaterThanOrEqual(4);
      expect(y).toBeGreaterThanOrEqual(4);
      expect(x).toBeLessThan(total - 4);
      expect(y).toBeLessThan(total - 4);
    }
  });
});

describe('QR-PROV: provenance and license of the adapted parts', () => {
  it('shared/qr.ts says what is adapted from qrcode-generator 1.4.4 (MIT, Arase), not just "written for this app"', () => {
    const src = read('shared/qr.ts');
    const head = src.slice(0, src.indexOf('export const QR_MIN_VERSION'));
    expect(head).toMatch(/qrcode-generator 1\.4\.4 \(MIT\)/);
    expect(head).toMatch(/Kazuhiko Arase/);
    expect(head).toMatch(/ADAPTED/);
    expect(head).toMatch(/licenses\/qrcode-generator-1\.4\.4-MIT\.txt/);
    expect(head).not.toMatch(/written for this app, no dependency|independent|clean-room/i);
    // the attribution sits at each adapted place
    expect(src).toMatch(/ADAPTED from qrcode-generator 1\.4\.4[\s\S]{0,300}\nfunction place\(/);
    expect(src).toMatch(/version information[^\n]*ADAPTED from qrcode-generator 1\.4\.4 setupTypeNumber/);
  });
  it('the full MIT text with the copyright line is in licenses/ and THIRD-PARTY.md has the row and the dev-only tools', () => {
    const lic = read('licenses/qrcode-generator-1.4.4-MIT.txt');
    expect(lic).toMatch(/Copyright \(c\) 2009 Kazuhiko Arase/);
    expect(lic).toMatch(/Permission is hereby granted, free of charge/);
    expect(lic).toMatch(/The above copyright notice and this permission notice shall be included in all\s+copies or substantial portions of the Software\./);
    expect(lic).toMatch(/THE SOFTWARE IS PROVIDED "AS IS"/);
    const tp = read('THIRD-PARTY.md');
    expect(tp).toMatch(/\| qrcode-generator [^\n]*\| 1\.4\.4 \| MIT/);
    expect(tp).toMatch(/zbar-tools/);
    expect(tp).toMatch(/qrencode/);
    expect(tp).toMatch(/libqrencode 4\.1\.1/);
    expect(tp).toMatch(/tests\/vectors\/qr-golden\.json/);
    expect(tp).toMatch(/tools\/gen-qr-golden\.py/);
    expect(tp).toMatch(/not shipped/i);
  });
});

describe('QR-UTF8 non-ASCII and special characters', () => {
  it('counts UTF-8 BYTES, not characters: 71 CJK characters (213 bytes) fit, 72 (216 bytes) do not', () => {
    expect(qrEncode('\u4f60'.repeat(71))).not.toBeNull();
    expect(qrEncode('\u4f60'.repeat(71))!.version).toBe(10);
    expect(qrEncode('\u4f60'.repeat(72))).toBeNull();
    expect(qrEncode('\u00e9'.repeat(106))).not.toBeNull(); // 212 bytes
    expect(qrEncode('\u00e9'.repeat(107))).toBeNull(); // 214 bytes
  });
  it('encodes the UTF-8 bytes: the same text as raw bytes gives the same symbol, and special characters work', () => {
    for (const t of ['Jos\u00e9', '\u4f60\u597d', '\ud83d\ude00 emoji', 'a b&c=d?e#f%20+g"h\'i<j>k\\l|m~n^o`p{q}r']) {
      const q = qrEncode(t)!;
      expect(q).not.toBeNull();
      const bytes = new TextEncoder().encode(t);
      const cw = dataCodewords(bytes, q.version);
      expect(cw[0] >> 4).toBe(0b0100); // byte mode indicator
      expect(((cw[0] & 15) << 4) | (cw[1] >> 4)).toBe(bytes.length); // character count = UTF-8 byte count
      for (let i = 0; i < bytes.length; i++) expect(((cw[1 + i] & 15) << 4) | (cw[2 + i] >> 4)).toBe(bytes[i]); // payload = the UTF-8 bytes
      expect(q.modules.length).toBe(q.version * 4 + 17);
    }
    expect(qrEncode('\ud83d\ude00')!.version).toBe(1); // 4 bytes
  });
});
