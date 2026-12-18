// Invite gate e2e (private Railway test, Dec 16 2026). Every other spec starts with the invite cookie from the config; this one
// starts with NO cookie: pages, assets and the socket are refused, a wrong code is refused, and the right code typed into the
// entry form lets three friends in to play a full hand (0 console errors, 0 HTTP errors after the gate).
import { test, expect, type Browser, type Page } from '@playwright/test';
import WebSocket from 'ws';
import { IPAD, PHONE, enter, closeModal, dealAndStartHand, pauseAndFinishHand } from './friends-kit.ts';
import { E2E_INVITE_CODE } from '../../playwright.config.ts';

// Close every browser.newContext() after each test so background tables do not keep animating
// across specs in the same --workers=1 WebKit process (gate 50374309229: 7 leaked contexts
// starved frame-timings 1194x834).
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close().catch(() => {})));
});

const NO_COOKIE = { cookies: [], origins: [] };
const base = () => 'http://127.0.0.1:' + process.env.E2E_PORT;

function wsStatus(headers: Record<string, string>) {
  return new Promise<string>((res) => {
    const s = new WebSocket(base().replace('http', 'ws') + '/ws', { headers });
    const done = (v: string) => { try { s.terminate(); } catch {} res(v); };
    s.on('open', () => done('open'));
    s.on('unexpected-response', (_q, r) => done(String(r.statusCode)));
    s.on('error', () => done('error'));
    setTimeout(() => done('timeout'), 8000);
  });
}

test('invite gate: no code refused (HTTP + ws), wrong code refused', async ({ browser }) => {
  for (const path of ['/', '/shop', '/index.html', '/styles/manifest.json']) {
    const r = await fetch(base() + path, { redirect: 'manual' });
    expect(r.status, path).toBe(401);
    const body = await r.text();
    expect(body).toContain('Invite code');
    expect(body).not.toMatch(/<script/i);
  }
  expect(await wsStatus({})).toBe('401');
  expect(await wsStatus({ cookie: 'felt_invite=nope' })).toBe('401');

  const ctx = await browser.newContext({ viewport: PHONE, storageState: NO_COOKIE });
  const page = await ctx.newPage();
  const first = await page.goto('/');
  expect(first!.status()).toBe(401);
  await expect(page.getByTestId('age-ok')).toHaveCount(0);
  await page.getByLabel('Invite code').fill('definitely-not-the-code');
  const [wrong] = await Promise.all([page.waitForResponse((r) => r.url().endsWith('/__invite')), page.getByRole('button', { name: 'Enter' }).click()]);
  expect(wrong.status()).toBe(403);
  await expect(page.getByRole('alert')).toHaveText('That code is not right.');
  await expect(page.getByTestId('age-ok')).toHaveCount(0);
  expect((await ctx.cookies()).filter((c) => c.name === 'felt_invite')).toEqual([]);
  await ctx.close();
});

test('invite gate: the right code lets three friends in and they play a full hand', async ({ browser }) => {
  const errors: string[] = [];
  const bad: string[] = [];
  async function gated(b: Browser, viewport: { width: number; height: number }): Promise<Page> {
    const ctx = await b.newContext({ viewport, deviceScaleFactor: 1, storageState: NO_COOKIE });
    const page = await ctx.newPage();
    expect((await page.goto('/'))!.status()).toBe(401);
    await page.getByLabel('Invite code').fill(E2E_INVITE_CODE);
    await page.getByRole('button', { name: 'Enter' }).click();
    await expect(page.getByTestId('age-ok')).toBeVisible();
    const ck = (await ctx.cookies()).find((c) => c.name === 'felt_invite');
    expect(ck?.httpOnly).toBe(true);
    // watch from here on (after the app's start-up fetches settle): the app must play with no console error and no HTTP error
    await page.waitForLoadState('networkidle');
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('response', (r) => r.status() >= 400 && bad.push(r.status() + ' ' + r.url()));
    return page;
  }
  const H = await gated(browser, IPAD), B = await gated(browser, IPAD), C = await gated(browser, PHONE);
  await enter(H, '/', 'Ace');
  await expect(H.getByTestId('hello')).toHaveText('Hi, Ace');
  await H.getByTestId('table-name-input').fill('Gate Felt');
  await H.getByTestId('create').click();
  await expect(H.getByTestId('table-name')).toHaveText('Gate Felt');
  await H.getByTestId('menu').click();
  await H.getByTestId('invite-open').click();
  const link = await H.getByTestId('invite-link').inputValue();
  const code = (await H.getByTestId('invite-code').textContent())!.trim();
  await H.keyboard.press('Escape');
  await closeModal(H);
  await enter(B, link, 'Bee');
  await expect(B.getByText('Request sent. Waiting for the host to approve you.')).toBeVisible();
  await enter(C, '/', 'Cy');
  await C.getByTestId('code-input').fill(code.toLowerCase());
  await C.getByTestId('join').click();
  await expect(C.getByTestId('pending')).toBeVisible();
  await H.getByTestId('menu').click();
  await H.getByTestId('host-open').click();
  await expect(H.getByTestId('approve-Bee')).toBeVisible();
  await H.getByTestId('approve-Bee').click();
  await H.getByTestId('approve-Cy').click();
  await closeModal(H);
  await expect(B.getByTestId('table-name')).toHaveText('Gate Felt');
  await expect(C.getByTestId('table-name')).toHaveText('Gate Felt');
  await H.getByTestId('sit-0').click();
  await B.getByTestId('sit-1').click();
  await C.getByTestId('sit-2').click();
  await expect(H.getByTestId('stack-0')).toHaveText('5,000 room chips');
  await dealAndStartHand(H, [H, B, C]);
  await pauseAndFinishHand(H, [H, B, C]);
  await expect(H.getByTestId('deal')).toBeVisible();
  expect(errors).toEqual([]);
  expect(bad).toEqual([]);
});

test('invite gate: a table invite link opened without the code is kept after the right code is entered', async ({ browser }) => {
  // host (already through the gate via the config cookie) makes a table and gets its invite link
  const hctx = await browser.newContext({ viewport: IPAD });
  const H = await hctx.newPage();
  await enter(H, '/', 'Ace');
  await expect(H.getByTestId('hello')).toHaveText('Hi, Ace');
  await H.getByTestId('table-name-input').fill('Link Felt');
  await H.getByTestId('create').click();
  await expect(H.getByTestId('table-name')).toHaveText('Link Felt');
  await H.getByTestId('menu').click();
  await H.getByTestId('invite-open').click();
  const link = await H.getByTestId('invite-link').inputValue();
  await closeModal(H);
  const path = new URL(link).pathname;
  expect(path).toMatch(/^\/j\/[A-Za-z0-9_-]{22}$/);

  // friend opens the link with NO invite cookie: code form, and the form remembers the link
  const bctx = await browser.newContext({ viewport: PHONE, storageState: NO_COOKIE });
  const B = await bctx.newPage();
  expect((await B.goto(link))!.status()).toBe(401);
  await expect(B.locator('input[name="next"]')).toHaveValue(path);
  // wrong code first: still refused, and the link is still remembered
  await B.getByLabel('Invite code').fill('definitely-not-the-code');
  await B.getByRole('button', { name: 'Enter' }).click();
  await expect(B.getByRole('alert')).toHaveText('That code is not right.');
  await expect(B.locator('input[name="next"]')).toHaveValue(path);
  // right code: back on the invite link, not the lobby
  await B.getByLabel('Invite code').fill(E2E_INVITE_CODE);
  await B.getByRole('button', { name: 'Enter' }).click();
  await expect(B.getByTestId('age-ok')).toBeVisible();
  expect(new URL(B.url()).pathname).toBe(path);
  await B.getByTestId('age-ok').click();
  await B.getByTestId('nickname').fill('Bee');
  await B.getByTestId('signup').click();
  await expect(B.getByText('Request sent. Waiting for the host to approve you.')).toBeVisible();
  await hctx.close();
  await bctx.close();
});
