// Seat menu (Paul S1), deterministic over a mocked WebSocket: at 2 (heads-up), 3, 6 and 9 seats, at 1194x834 and 390x844, tap every
// opponent's portrait, name tag and quick-chat bubble with a REAL pointer click at the centre of the tap target. For each tap:
//  - the tap target is on screen and is the topmost element at its centre (no neighbour, board, top bar or bottom bar over it),
//  - the Mute/Block menu of THAT seat opens (its name is shown),
//  - the menu is fully on screen and is the topmost element at its centre, its four corners and the centre of each of its buttons,
//  - Escape closes it.
// All problems are collected and listed together, so a failure shows every seat that is wrong.
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fakeTable } from './fake-table.ts';
import { openMocked } from './mock-ws.ts';

// Every test makes its own contexts with browser.newContext (a mocked socket page each). Playwright only closes them when the worker
// ends, so ~60 open pages kept animating and starved the later tests (loop 2357, load 100). Close them after each test.
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close().catch(() => {})));
});

const SHOTS = process.env.SHOTS_DIR ?? join(process.cwd(), 'test-results/shots');
mkdirSync(SHOTS, { recursive: true });
const IPAD = { width: 1194, height: 834 };
const PHONE = { width: 390, height: 844 };

type Tap = { seat: number; name: string; where: string; x: number; y: number; w: number; h: number; ok: boolean; hitBy: string };

/** Every seat-tap button of every opponent seat: its box and what is on top at its centre. */
async function taps(page: Page): Promise<Tap[]> {
  return page.evaluate(() => {
    const out: Tap[] = [];
    document.querySelectorAll('.seat').forEach((seatEl) => {
      const tag = seatEl.querySelector('[data-testid^="seat-"][data-name]') as HTMLElement | null;
      if (!tag) return;
      const seat = Number((tag.dataset.testid ?? '').replace('seat-', ''));
      const name = tag.dataset.name ?? '';
      seatEl.querySelectorAll('button.seat-tap').forEach((b) => {
        const where = (b as HTMLElement).dataset.testid!.replace('seat-tap-', '');
        const r = b.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const top = document.elementFromPoint(cx, cy);
        const ok = !!top && (top === b || b.contains(top));
        const d = (el: Element | null) => (el ? `${el.tagName.toLowerCase()}.${String((el as HTMLElement).className).split(' ').join('.')}${(el as HTMLElement).dataset?.testid ? '[' + (el as HTMLElement).dataset.testid + ']' : ''}` : 'nothing');
        out.push({ seat, name, where, x: r.left, y: r.top, w: r.width, h: r.height, ok, hitBy: ok ? '' : d(top) });
      });
    });
    return out;
  });
}

async function menuProblems(page: Page, vp: { width: number; height: number }, who: string, name: string): Promise<string[]> {
  const out: string[] = [];
  const m = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="seat-menu"]') as HTMLElement | null;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const hit = (x: number, y: number) => { const t = document.elementFromPoint(x, y); return !!t && (t === el || el.contains(t)); };
    const inset = 6;
    const pts = { centre: [r.left + r.width / 2, r.top + r.height / 2], tl: [r.left + inset, r.top + inset], tr: [r.right - inset, r.top + inset], bl: [r.left + inset, r.bottom - inset], br: [r.right - inset, r.bottom - inset] } as Record<string, number[]>;
    const corners = Object.fromEntries(Object.entries(pts).map(([k, [x, y]]) => [k, hit(x, y)]));
    const btns = ['seat-menu-mute', 'seat-menu-block'].map((id) => {
      const b = document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
      if (!b) return { id, ok: false };
      const q = b.getBoundingClientRect();
      const t = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
      return { id, ok: !!t && (t === b || b.contains(t)) };
    });
    return { x: r.left, y: r.top, r: r.right, b: r.bottom, name: el.querySelector('.seat-menu-name')?.textContent ?? '', corners, btns };
  });
  if (!m) return [`${who}: no menu opened`];
  if (m.name !== name) out.push(`${who}: menu is for "${m.name}", not "${name}"`);
  if (!(m.x >= 0 && m.y >= 0 && m.r <= vp.width && m.b <= vp.height)) out.push(`${who}: menu [${m.x.toFixed(0)}-${m.r.toFixed(0)} x ${m.y.toFixed(0)}-${m.b.toFixed(0)}] not fully on the ${vp.width}x${vp.height} screen`);
  for (const [k, v] of Object.entries(m.corners)) if (!v) out.push(`${who}: menu ${k} is covered by another element`);
  for (const b of m.btns) if (!b.ok) out.push(`${who}: ${b.id} is covered by another element`);
  return out;
}

for (const vp of [IPAD, PHONE]) {
  for (const n of [2, 3, 6, 9]) {
    test(`seat menu: ${n} seats, ${vp.width}x${vp.height}: every portrait, tag and bubble tap opens its own menu, fully on screen and on top`, async ({ browser }) => {
      const { page, show, push } = await openMocked(browser, false);
      await page.setViewportSize(vp);
      show(fakeTable(n, 0, false));
      await expect(page.locator('button.seat-tap').first()).toBeAttached();
      await page.waitForTimeout(600); // deal-in animations
      const problems: string[] = [];
      let shot = false;
      const seats = [...new Set((await taps(page)).map((t) => t.seat))];
      expect(seats.length, 'one tap set per opponent').toBe(n - 1);
      // portraits and tags first, with no bubble showing; then the bubbles one after another (earlier ones are still up, as in real play)
      const order: [number, string][] = [
        ...seats.flatMap((seat) => ['portrait', 'tag'].map((w): [number, string] => [seat, w])),
        ...seats.map((seat): [number, string] => [seat, 'bubble']),
      ];
      {
        for (const [seat, where] of order) {
          if (where === 'bubble') {
            push({ t: 'quickChat', playerId: `p${seat}`, seat, id: 'qc_nice_hand', uid: `u${seat}-${Date.now()}` });
            await page.waitForTimeout(60);
          }
          const t = (await taps(page)).find((x) => x.seat === seat && x.where === where);
          const who = `${n} seats ${vp.width}x${vp.height} seat ${seat} ${where}`;
          if (!t) { problems.push(`${who}: no tap target`); continue; }
          const cx = t.x + t.w / 2, cy = t.y + t.h / 2;
          if (!(cx >= 0 && cx <= vp.width && cy >= 0 && cy <= vp.height)) { problems.push(`${who}: tap target centre (${cx.toFixed(0)},${cy.toFixed(0)}) is off screen`); continue; }
          if (!t.ok) { problems.push(`${who}: tap at (${cx.toFixed(0)},${cy.toFixed(0)}) is intercepted by ${t.hitBy}`); continue; }
          await page.mouse.click(cx, cy);
          await page.waitForTimeout(80);
          const found = await menuProblems(page, vp, who, t.name);
          problems.push(...found);
          if (!found.length && !shot && where === 'tag' && seat === seats[seats.length - 1]) {
            shot = true;
            await page.screenshot({ path: join(SHOTS, `38-seat-menu-${n}seats-${vp.width}x${vp.height}.png`) });
          }
          await page.keyboard.press('Escape');
          await page.waitForTimeout(40);
          if (await page.locator('[data-testid="seat-menu"]').count()) problems.push(`${who}: Escape did not close the menu`);
        }
      }
      expect(problems, 'seat menu problems').toEqual([]);
    });
  }
}

test('seat menu: stays open, on screen and on top when the window is resized (rotation)', async ({ browser }) => {
  const { page, show } = await openMocked(browser, false);
  await page.setViewportSize(PHONE);
  show(fakeTable(6, 0, false));
  await page.waitForTimeout(600);
  await page.locator('[data-testid="seat-tap-tag"]').first().click();
  await expect(page.locator('[data-testid="seat-menu"]')).toBeVisible();
  const name = await page.locator('.seat-menu-name').textContent();
  for (const vp of [{ width: 844, height: 390 }, IPAD, PHONE]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(250);
    const problems = await menuProblems(page, vp, `resized to ${vp.width}x${vp.height}`, name ?? '');
    expect(problems).toEqual([]);
  }
});
