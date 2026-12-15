import { describe, it, expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Paul's art QA: the release tarball must not carry _raw/_src/__pycache__/contact sheets, or art missing from the manifest.
describe('release pack check', () => {
  // PACK-1 builds the pack with tools/pack.sh, which runs `git archive`, so it only works in a git checkout.
  // In an unpacked release tarball (no .git) it is skipped, not failed.
  const inGit = existsSync('.git');
  // tools/pack.sh now runs tools/check-www-fresh.sh, which fails when www/ is missing or stale. A fresh checkout (CI)
  // has no www/ because unit tests run before the Build step, so build the client here, as the release flow does before packing.
  const buildClient = () => { if (inGit) execFileSync('npx', ['vite', 'build'], { stdio: 'ignore' }); };
  it.skipIf(!inGit)('PACK-1: the real pack (git HEAD) passes the check', () => {
    buildClient();
    const out = join(mkdtempSync(join(tmpdir(), 'pack-')), 'p.tgz');
    const r = spawnSync('bash', ['tools/pack.sh', out], { encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('PACK CHECK PASS');
  });
  it.skipIf(!inGit)('PACK-3 (Paul r1 S3): release CHANGES.md / THIRD-PARTY.md come from the packed copies; a stale docs copy fails the pack', () => {
    buildClient();
    const d = mkdtempSync(join(tmpdir(), 'packdocs-'));
    const out = join(d, 'p.tgz');
    const docs = join(d, 'docs');
    const r1 = spawnSync('bash', ['tools/pack.sh', out, docs], { encoding: 'utf8' });
    expect(r1.status, r1.stderr).toBe(0);
    expect(r1.stdout).toContain('DOCS MATCH');
    for (const f of ['CHANGES.md', 'THIRD-PARTY.md']) expect(readFileSync(join(docs, f), 'utf8')).toBe(execFileSync('git', ['show', `HEAD:${f}`], { encoding: 'utf8' }));
    const r2 = spawnSync('bash', ['tools/pack.sh', out, docs], { encoding: 'utf8' });
    expect(r2.status, r2.stderr).toBe(0);
    writeFileSync(join(docs, 'CHANGES.md'), readFileSync(join(docs, 'CHANGES.md'), 'utf8') + '\nonly in the docs folder\n');
    const r3 = spawnSync('bash', ['tools/pack.sh', out, docs], { encoding: 'utf8' });
    expect(r3.status).toBe(1);
    expect(r3.stderr).toContain('differs from the packed CHANGES.md');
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

describe('www freshness check used by tools/pack.sh', () => {
  const inGit = existsSync('.git');
  it.skipIf(!inGit)('fails loudly when www/ is missing, and passes after a fresh build', () => {
    const bak = join(mkdtempSync(join(tmpdir(), 'wwwbak-')), 'www');
    const had = existsSync('www');
    if (had) execFileSync('mv', ['www', bak]);
    try {
      const r = spawnSync('bash', ['tools/check-www-fresh.sh'], { encoding: 'utf8' });
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('WWW STALE');
    } finally {
      if (had) execFileSync('mv', [bak, 'www']);
    }
    execFileSync('npx', ['vite', 'build'], { stdio: 'ignore' });
    const ok = spawnSync('bash', ['tools/check-www-fresh.sh'], { encoding: 'utf8' });
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stdout).toContain('WWW FRESH');
  });
});
