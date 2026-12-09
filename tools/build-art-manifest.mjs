// Builds client/public/art/manifest.json: art key (item id) -> URL.
// final/<key>.webp (Yuri's art, written by tools/sync-art.py from design/art/) wins over
// placeholder/<key>.webp. Drop-in: new final file with the same key, no code change.
import { readdirSync, existsSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const pub = join(dirname(fileURLToPath(import.meta.url)), '../client/public/art');
const list = (d) => (existsSync(join(pub, d)) ? readdirSync(join(pub, d)).filter((f) => /^[A-Za-z][A-Za-z_-]*\.webp$/.test(f)) : []);
const finals = list('final');
const placeholders = list('placeholder');
const manifest = {};
for (const f of placeholders) manifest[f.replace(/\.webp$/, '')] = '/art/placeholder/' + f;
for (const f of finals) manifest[f.replace(/\.webp$/, '')] = '/art/final/' + f;
const sorted = Object.fromEntries(Object.keys(manifest).sort().map((k) => [k, manifest[k]]));
writeFileSync(join(pub, 'manifest.json'), JSON.stringify(sorted, null, 2) + '\n');
console.log(`art manifest: ${Object.keys(sorted).length} keys (${finals.length} final, ${placeholders.length} placeholder files)`);
