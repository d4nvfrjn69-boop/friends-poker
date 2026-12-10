// Fails (exit 1) if a release tarball holds any path Paul's art QA bans, or any art file the manifest doesn't list.
// Usage: node tools/check-pack.mjs <tarball.tgz>
import { execFileSync } from 'node:child_process';
const tgz = process.argv[2];
if (!tgz) { console.error('usage: check-pack.mjs <tarball>'); process.exit(2); }
const files = execFileSync('tar', ['-tzf', tgz], { encoding: 'utf8' }).split('\n').filter((f) => f && !f.endsWith('/'));
const problems = [];
const BANNED = [/(^|\/)_raw\//, /(^|\/)_src\//, /(^|\/)__pycache__\//, /_contact-sheet\.png$/, /avatars-pixar-v1/, /(^|\/)node_modules\//, /(^|\/)superseded\//, /(^|\/)data\//, /\.db$/, /(^|\/)test-results\//, /\.(ttf|otf|woff2?)$/i];
// One allowed exception: the old friends.spec.ts (not run: playwright testIgnore '**/superseded/**'), packed for the coverage unit test.
const ALLOWED = new Set([`${files[0].split('/')[0]}/tests/e2e/superseded/friends.spec.ts`]);
for (const f of files) if (!ALLOWED.has(f)) for (const b of BANNED) if (b.test(f)) problems.push(`banned path: ${f}`);
const root = files[0].split('/')[0];
const manifestPath = `${root}/client/public/art/manifest.json`;
if (!files.includes(manifestPath)) problems.push('manifest.json missing');
else {
  const manifest = JSON.parse(execFileSync('tar', ['-xzOf', tgz, manifestPath], { encoding: 'utf8' }));
  const listed = new Set(Object.values(manifest).map((u) => `${root}/client/public${u}`));
  for (const f of files) if (f.startsWith(`${root}/client/public/art/`) && !f.endsWith('manifest.json') && !listed.has(f)) problems.push(`art not in manifest: ${f}`);
  for (const f of listed) if (!files.includes(f)) problems.push(`manifest lists missing file: ${f}`);
}
if (problems.length) { console.error('PACK CHECK FAIL\n' + problems.join('\n')); process.exit(1); }
console.log(`PACK CHECK PASS: ${files.length} files, no _raw/_src/__pycache__/contact-sheet/font files, every art file is in the manifest`);
