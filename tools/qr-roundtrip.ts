// Dev-only decode round-trip: render QR codes from shared/qr.ts to images and decode them with zbarimg (zbar-tools, a system tool;
// never shipped, never a dependency). Exits 2 if zbarimg is not installed (so a skipped check can never be mistaken for a pass),
// 1 if any decode differs, 0 when every code decodes to exactly its input.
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
let bad = 0;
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
  const r = spawnSync('zbarimg', ['--raw', '-q', file], { encoding: 'utf8' });
  const got = r.stdout.replace(/\n$/, '');
  if (r.status !== 0 || got !== c.text) {
    console.log(`FAIL ${c.name} v${q.version}: status ${r.status}, decoded ${JSON.stringify(got)} expected ${JSON.stringify(c.text)}`);
    bad++;
  }
});
console.log(`${cases.length} codes rendered and decoded with zbarimg; ${cases.length - bad} exact, ${bad} failed. Versions used: ${[...byVersion].sort((a, b) => a[0] - b[0]).map(([v, n]) => `v${v}x${n}`).join(' ')}`);
process.exit(bad ? 1 : 0);
