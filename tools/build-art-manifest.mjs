// Builds client/public/art/manifest.json: item id -> image URL.
// Yuri's final art in /workspace/team/poker/design/art/<id>.(webp|png) wins over the
// placeholder renders in client/public/art/placeholder/<id>.webp. No code change needed:
// drop a file named by item id and run `npm run art` (also run by `npm start`).
import { readdirSync, existsSync, mkdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pub = join(root, 'client/public/art');
const finalDir = process.env.ART_DIR ?? join(root, '../design/art');
const placeholder = join(pub, 'placeholder');
const custom = join(pub, 'final');
const manifest = { _note: 'item id -> art URL. final/ = designer art, placeholder/ = generated placeholder.' };
const keys = new Set();
for (const f of readdirSync(placeholder)) if (f.endsWith('.webp')) keys.add(f.replace(/\.webp$/, ''));
let finals = [];
if (existsSync(finalDir)) finals = readdirSync(finalDir).filter((f) => /^[a-z][a-z_-]*\.(webp|png)$/.test(f));
for (const f of finals) keys.add(f.replace(/\.(webp|png)$/, ''));
mkdirSync(custom, { recursive: true });
for (const k of [...keys].sort()) {
  const fin = finals.find((f) => f === k + '.webp') ?? finals.find((f) => f === k + '.png');
  if (fin) {
    copyFileSync(join(finalDir, fin), join(custom, fin));
    manifest[k] = '/art/final/' + fin;
  } else manifest[k] = '/art/placeholder/' + k + '.webp';
}
writeFileSync(join(pub, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`art manifest: ${keys.size} keys, ${finals.length} final from ${finalDir}`);
