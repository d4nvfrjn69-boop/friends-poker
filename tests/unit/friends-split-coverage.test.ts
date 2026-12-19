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
  // deliberate rewrite (Dec 15, listed in FRIENDS-SPLIT-COVERAGE.md item 9): old line 64 swallowed every click failure and gave
  // up after 2500 ms (gate 49588299148 job 3). Commit 39376f2 replaced the local tap with tapAction in friends-kit.ts: normal
  // 15 s action limit, click errors not swallowed, on a timeout the real state is checked without clicking again. It counts as
  // covered only while actRound uses tapAction AND tapAction still has its replacement body (checked below).
  [`return el.click({ timeout: 2500 }).then(() => true, () => false);`]: `const tap = tapAction;`,
  // deliberate rewrite (Dec 19, listed in FRIENDS-SPLIT-COVERAGE.md item 10): db911b9 made Escape close every Modal, so the old
  // "Escape, then click .modal-back" timed out on the click (gate 50472944449, 17 e2e failures). Every modal close now goes
  // through closeModal in friends-kit.ts: one Escape, then it asserts .modal-back is hidden. Counts as covered only while
  // closeModal still has that body (checked below).
  [`await H.keyboard.press('Escape');`]: `await page.keyboard.press('Escape');`,
  [`await H.locator('.modal-back').click({ position: { x: 5, y: 5 } });`]: `await closeModal(H);`,
  [`await B.locator('.modal-back').click({ position: { x: 5, y: 5 } });`]: `await closeModal(B);`,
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
    // replacement for old line 64 must still be the new tapAction (fails closed if it is changed back or weakened)
    const kit = readFileSync(join(E2E, 'friends-kit.ts'), 'utf8');
    for (const line of [
      'export async function tapAction(p: Page, id: string): Promise<boolean> {',
      '    await el.click();',
      '      if (landed(id, before, await actionState(p))) return true;',
      '    throw new Error(`tap ${id}: click failed and the action did not land',
    ]) expect(kit, `tapAction replacement line missing: ${line}`).toContain(line);
    expect(kit).not.toContain('click({ timeout: 2500 })');
    expect(existsSync(join(E2E, 'tap-negative.spec.ts')), 'tap-negative spec').toBe(true);
    // replacement for the old modal-close lines must still close with Escape and verify the modal is hidden
    for (const line of [
      'export async function closeModal(page: Page) {',
      "  await page.keyboard.press('Escape');",
      "  await expect(page.locator('.modal-back')).toBeHidden();",
    ]) expect(kit, `closeModal replacement line missing: ${line}`).toContain(line);
    expect(readFileSync(join(E2E, 'tap-negative.spec.ts'), 'utf8')).toContain('tap call: click failed and the action did not land');
  });
  it('the old test is not run (testIgnore) and the map is in the repo', () => {
    expect(readFileSync(join(E2E, '..', '..', 'playwright.config.ts'), 'utf8')).toContain("testIgnore: '**/superseded/**'");
    expect(existsSync(join(E2E, 'FRIENDS-SPLIT-COVERAGE.md'))).toBe(true);
  });
});
