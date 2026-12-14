// Dev-only decode round-trip: render QR codes from shared/qr.ts to images and decode them with zbarimg (zbar-tools, a system tool;
// never shipped, never a dependency). Exits 2 if zbarimg is not installed (so a skipped check can never be mistaken for a pass),
// 1 if any decode differs, 0 when every code decodes to exactly its input.
// NOTE: -Sbinary makes zbarimg print the QR's bytes untouched. Without it zbar GUESSES a text encoding for byte-mode data that has no ECI marker and can
// mangle valid UTF-8 (e.g. "Jos\u00e9" came back as "Jos\u77e9"); the QR bytes are UTF-8, which is what phone cameras expect.
// usage: npx tsx tools/qr-roundtrip.ts [outDir]
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { qrEncode, QR_QUIET_ZONE } from '../shared/qr.ts';

const out = process.argv[2] ?? '/tmp/qr-roundtrip';
mkdirSync(out, { recursive: true });
const probe = spawnSync('zbarimg', ['--version'], { encoding: 'utf8' });
if (probe.error || probe.status !== 0) {
  console.log('SKIPPED: zbarimg is not installed (apt install zbar-tools). No decode check was run.');
  process.exit(2);
}
console.log(`zbarimg ${probe.stdout.trim()}`);

/** Black-and-white PBM (P1), `px` pixels per module, with the 4-module quiet zone. */
function pbm(modules: boolean[][], px: number): string {
  const n = modules.length + 2 * QR_QUIET_ZONE;
  const rows: string[] = [];
  for (let y = 0; y < n; y++) {
    const row: string[] = [];
    for (let x = 0; x < n; x++) {
      const my = y - QR_QUIET_ZONE, mx = x - QR_QUIET_ZONE;
      row.push(my >= 0 && mx >= 0 && my < modules.length && mx < modules.length && modules[my][mx] ? '1' : '0');
    }
    const line = row.flatMap((c) => Array(px).fill(c)).join(' ');
    for (let k = 0; k < px; k++) rows.push(line);
  }
  return `P1\n${n * px} ${n * px}\n${rows.join('\n')}\n`;
}

const cases: { name: string; text: string }[] = [];
const origins = ['http://127.0.0.1:8787', 'http://127.0.0.1:18797', 'http://192.168.1.20:8787', 'http://10.0.0.5:8787', 'https://friends-poker.example', 'https://play.friends-poker.example.com'];
for (const o of origins) for (let i = 0; i < 4; i++) cases.push({ name: 'invite', text: `${o}/j/${randomBytes(16).toString('base64url')}` }); // exactly the server's token format
for (let len = 1; len <= 213; len++) {
  const text = Array.from({ length: len }, (_, i) => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_/:.'[(i * 7 + len) % 66]).join('');
  cases.push({ name: `len${len}`, text });
}
// Non-ASCII (UTF-8, 2/3/4 bytes per character) and special characters. The QR holds the UTF-8 bytes; zbarimg --raw prints them back.
const specials = ' !"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~';
const utf8Texts = [
  'http://192.168.1.20:8787/j/' + 'A'.repeat(22) + '?name=Jos\u00e9',
  'caf\u00e9 na\u00efve \u00fcber \u00f1 \u00df \u00e5',
  '\u0414\u043e\u0431\u0440\u043e \u043f\u043e\u0436\u0430\u043b\u043e\u0432\u0430\u0442\u044c \u03b1\u03b2\u03b3',
  '\u4f60\u597d\uff0c\u670b\u53cb\u4eec\uff01\u6b22\u8fce\u6765\u73a9\u724c',
  '\u3053\u3093\u306b\u3061\u306f \ud55c\uad6d\uc5b4 \u0e2a\u0e27\u0e31\u0e2a\u0e14\u0e35',
  '\u2660\u2665\u2666\u2663 \u20ac \u00a3 \u00a5 \u2014 \u201cquotes\u201d',
  '\ud83c\udccf \ud83d\ude00 \ud83d\udc4d \ud83c\udfb2 emoji',
  'mix: a\u00e9\u4f60\ud83d\ude00z',
  'http://10.0.0.5:8787/j/abc?x=1&y=2#frag%20ment+plus',
  specials,
  'x' + specials + 'y' + specials,
  'back\\slash "double" \'single\' <tag> {json:1} [a,b] ~tilde^ `tick`',
  'Tab\there',
];
for (const t of utf8Texts) cases.push({ name: 'utf8', text: t });
// UTF-8 byte-length edges: exactly 213 bytes still encodes (v10-M), 214 does not (checked below, not decoded).
const mb = (bytes: number) => { let t = ''; while (Buffer.byteLength(t) + 3 <= bytes) t += '\u4f60'; while (Buffer.byteLength(t) + 2 <= bytes) t += '\u00e9'; while (Buffer.byteLength(t) < bytes) t += 'a'; return t; };
for (const n of [20, 77, 78, 134, 135, 213]) cases.push({ name: `utf8-${n}bytes`, text: mb(n) });
let bad = 0;
if (qrEncode(mb(214)) !== null) { console.log('FAIL 214 UTF-8 bytes must not encode (limit is 213)'); bad++; }
if (qrEncode('\u4f60'.repeat(72)) !== null) { console.log('FAIL 72 CJK characters = 216 bytes must not encode'); bad++; }
if (qrEncode('\u4f60'.repeat(71)) === null) { console.log('FAIL 71 CJK characters = 213 bytes must encode'); bad++; }
const byVersion = new Map<number, number>();
cases.forEach((c, i) => {
  const q = qrEncode(c.text);
  if (!q) {
    console.log(`FAIL ${c.name}: no QR for ${c.text.length} bytes`);
    bad++;
    return;
  }
  byVersion.set(q.version, (byVersion.get(q.version) ?? 0) + 1);
  const file = join(out, `${String(i).padStart(3, '0')}-${c.name}.pbm`);
  writeFileSync(file, pbm(q.modules, 6));
  const r = spawnSync('zbarimg', ['--raw', '-q', '-Sbinary', file]);
  let raw = r.stdout as Buffer;
  if (raw.length && raw[raw.length - 1] === 0x0a) raw = raw.subarray(0, raw.length - 1); // zbarimg ends the line
  const got = raw.toString('utf8');
  if (r.status !== 0 || !raw.equals(Buffer.from(c.text, 'utf8'))) {
    console.log(`FAIL ${c.name} v${q.version}: status ${r.status}, decoded ${JSON.stringify(got)} (${raw.length} bytes) expected ${JSON.stringify(c.text)} (${Buffer.byteLength(c.text)} bytes)`);
    bad++;
  }
});
console.log(`${cases.length} codes rendered and decoded with zbarimg; ${cases.length - bad} exact, ${bad} failed. Versions used: ${[...byVersion].sort((a, b) => a[0] - b[0]).map(([v, n]) => `v${v}x${n}`).join(' ')}`);
process.exit(bad ? 1 : 0);
