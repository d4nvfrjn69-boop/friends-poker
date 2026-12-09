import { describe, it, expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Paul's art QA: the release tarball must not carry _raw/_src/__pycache__/contact sheets, or art missing from the manifest.
describe('release pack check', () => {
  // PACK-1 builds the pack with tools/pack.sh, which runs `git archive`, so it only works in a git checkout.
  // In an unpacked release tarball (no .git) it is skipped, not failed.
  const inGit = existsSync('.git');
  it.skipIf(!inGit)('PACK-1: the real pack (git HEAD) passes the check', () => {
    const out = join(mkdtempSync(join(tmpdir(), 'pack-')), 'p.tgz');
    const r = spawnSync('bash', ['tools/pack.sh', out], { encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('PACK CHECK PASS');
  });
  it('PACK-2: a pack with _raw/, __pycache__/ or non-manifest art fails', () => {
    const d = mkdtempSync(join(tmpdir(), 'bad-'));
    const root = join(d, 'friends-poker');
    for (const sub of ['client/public/art/final', 'design/art/_raw', 'tools/__pycache__']) mkdirSync(join(root, sub), { recursive: true });
    writeFileSync(join(root, 'client/public/art/manifest.json'), '{}');
    writeFileSync(join(root, 'client/public/art/final/stray.webp'), 'x');
    writeFileSync(join(root, 'design/art/_raw/a.png'), 'x');
    writeFileSync(join(root, 'tools/__pycache__/x.pyc'), 'x');
    const tgz = join(d, 'bad.tgz');
    execFileSync('tar', ['-czf', tgz, '-C', d, 'friends-poker']);
    const r = spawnSync('node', ['tools/check-pack.mjs', tgz], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('_raw');
    expect(r.stderr).toContain('__pycache__');
    expect(r.stderr).toContain('art not in manifest');
  });
});
