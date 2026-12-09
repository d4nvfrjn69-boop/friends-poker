// Invite-panel QR checks shared by the e2e specs: layout (visible, big enough, clear of the link/code/buttons) and, when zbarimg
// (zbar-tools, a dev-only system tool) is installed, a real decode of the rendered QR that must equal the invite link exactly.
import { expect, type Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const zbarAvailable = (() => {
  const r = spawnSync('zbarimg', ['--version'], { encoding: 'utf8' });
  return !r.error && r.status === 0;
})();

export const qrDecodeLog: string[] = [];

/** Screenshot of the rendered QR element, decoded with zbarimg. Returns the decoded text (raw), or null if zbarimg is missing. */
export async function decodeRenderedQr(page: Page, outDir: string, name: string): Promise<string | null> {
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, `${name}.png`);
  await page.getByTestId('invite-qr').locator('svg').screenshot({ path: file });
  if (!zbarAvailable) return null;
  const r = spawnSync('zbarimg', ['--raw', '-q', file], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.replace(/\n$/, '') : `zbarimg exit ${r.status}: ${r.stderr}`;
}

/** At the current viewport: the QR is fully on screen, at least 180 CSS px wide with at least 5 px per module, and clear of the other invite controls. */
export async function checkInviteQrLayout(page: Page, label: string) {
  const m = await page.evaluate(() => {
    const box = (el: Element | null) => (el ? (({ left, top, right, bottom, width, height }) => ({ left, top, right, bottom, width, height }))(el.getBoundingClientRect()) : null);
    const svg = document.querySelector('[data-testid="invite-qr"] svg');
    const vb = svg?.getAttribute('viewBox')?.split(' ').map(Number) ?? [0, 0, 1, 1];
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      svg: box(svg ?? null),
      modules: vb[2],
      others: ['invite-link', 'invite-code', 'invite-share', 'invite-new'].map((id) => [id, box(document.querySelector(`[data-testid="${id}"]`))] as const),
      figure: box(document.querySelector('[data-testid="invite-qr"]')),
    };
  });
  const s = m.svg!;
  expect(s, `${label}: QR svg present`).not.toBeNull();
  expect(s.width, `${label}: QR width`).toBeGreaterThanOrEqual(180);
  expect(Math.abs(s.width - s.height), `${label}: QR is square`).toBeLessThan(1);
  expect(s.width / m.modules, `${label}: CSS px per module`).toBeGreaterThanOrEqual(5);
  expect(s.left, `${label}: QR inside the screen (left)`).toBeGreaterThanOrEqual(0);
  expect(s.right, `${label}: QR inside the screen (right)`).toBeLessThanOrEqual(m.vw);
  expect(s.top, `${label}: QR inside the screen (top)`).toBeGreaterThanOrEqual(0);
  expect(s.bottom, `${label}: QR inside the screen (bottom, no scrolling needed)`).toBeLessThanOrEqual(m.vh);
  for (const [id, b] of m.others) {
    if (!b) continue;
    const hit = s.left < b.right && b.left < s.right && s.top < b.bottom && b.top < s.bottom;
    expect(hit, `${label}: QR overlaps ${id}`).toBe(false);
  }
}
