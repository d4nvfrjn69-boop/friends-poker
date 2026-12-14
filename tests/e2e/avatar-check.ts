// e2e wrapper for tests/avatar-art-check.ts: reads the seat avatar (data-char, img src) and the active style from the
// page, fetches /styles/manifest.json from the served app, and checks the manifest's files exist on disk.
import { expect, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { avatarArtProblems } from '../avatar-art-check.ts';

const PUBLIC = join(process.cwd(), 'client/public');

/** Fails unless the .ava at selector shows exactly expectedChar, drawn from the active approved style's manifest slot. */
export async function expectSeatAvatar(page: Page, selector: string, expectedChar: string) {
  const ava = page.locator(selector);
  await expect(ava).toHaveCount(1);
  await expect(ava.locator('img')).toHaveCount(1);
  await expect.poll(() => ava.locator('img').evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  const seen = {
    char: await ava.getAttribute('data-char'),
    src: await ava.locator('img').getAttribute('src'),
    activeStyle: await page.evaluate(() => document.documentElement.dataset.style ?? null),
  };
  const res = await page.request.get('/styles/manifest.json');
  expect(res.status(), '/styles/manifest.json status').toBe(200);
  const manifest: unknown = await res.json();
  const problems = avatarArtProblems(seen, expectedChar, manifest, (p) => existsSync(join(PUBLIC, p)));
  expect(problems, 'seat avatar ' + selector + ': ' + JSON.stringify(seen)).toEqual([]);
}
