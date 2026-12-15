// Nothing dropped by the friends.spec.ts split: every action / assertion / shot / layout-check line of the old single test
// (tests/e2e/superseded/friends.spec.ts, kept in the repo and packed in the tarball, never run) must appear verbatim in the new specs
// (friends-N-*.spec.ts + friends-kit.ts), apart from the listed rewrites (see tests/e2e/FRIENDS-SPLIT-COVERAGE.md).
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const E2E = join(import.meta.dirname, '..', 'e2e');
const OLD = join(E2E, 'superseded', 'friends.spec.ts');
const NEW_FILES = readdirSync(E2E).filter((f) => /^friends-.*\.ts$/.test(f));
const PAT = /expect\(|shot\(|\.screenshot\(|check[A-Z]\w*\(|post\(|\.click\(|\.fill\(|\.check\(|\.goto\(|\.reload\(|\.goBack\(|waitForEvent|\.press\(/;
// the new pages are `C!` where the kit returns them optional; the banner message got a suffix; `post` is exported from the kit
// deliberate rewrite (Dec 13, listed in FRIENDS-SPLIT-COVERAGE.md item 7): the old src regex on the file name is stale since the
// Style switcher loads avatars from style paths; it counts as covered only while spec 6 has the stricter identity + manifest check.
const REWRITES: Record<string, string> = {
  [`await expect(H.locator('[data-testid="seat-1"] .ava img')).toHaveAttribute('src', /char_hana/);`]:
    `await expectSeatAvatar(H, '[data-testid="seat-1"] .ava', 'char_hana');`,
  // deliberate rewrite (Dec 14, listed in FRIENDS-SPLIT-COVERAGE.md item 8): red-team Medium 1 means the seed is never
  // revealed, so the old note "folded cards can be worked out too" is no longer true. The check now asserts the new note.
  [`await expect(H.getByTestId('verify')).toContainText('folded cards can be worked out too');`]:
    `await expect(H.getByTestId('verify')).toContainText('does not prove the shuffle itself was fair');`,
};
const norm = (l: string) =>
  l.trim().replace(/\bC!/g, 'C').replace(/^export const post/, 'const post').replace(" (pages are held on the all-in view)'", "'");

describe('friends split coverage', () => {
  it('the six new specs exist', () => {
    expect(NEW_FILES.filter((f) => f.endsWith('.spec.ts')).length).toBe(6);
  });
  it('the old test is present (repo and tarball), so the line check below never skips', () => {
    expect(existsSync(OLD)).toBe(true);
  });
  it('every action, assertion, shot and layout check of the old test is in the new specs', () => {
    const now = new Set(NEW_FILES.flatMap((f) => readFileSync(join(E2E, f), 'utf8').split('\n')).map(norm));
    const missing = readFileSync(OLD, 'utf8')
      .split('\n')
      .map((l, i) => ({ n: i + 1, t: norm(l) }))
      .filter((x) => PAT.test(x.t) && !x.t.startsWith('//') && !(now.has(x.t) || (x.t in REWRITES && now.has(REWRITES[x.t]))))
      .map((x) => `old line ${x.n}: ${x.t}`);
    expect(missing).toEqual([]);
  });
  it('the old test is not run (testIgnore) and the map is in the repo', () => {
    expect(readFileSync(join(E2E, '..', '..', 'playwright.config.ts'), 'utf8')).toContain("testIgnore: '**/superseded/**'");
    expect(existsSync(join(E2E, 'FRIENDS-SPLIT-COVERAGE.md'))).toBe(true);
  });
});
