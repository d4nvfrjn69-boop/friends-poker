// Showdown reveal: every player must SEE the other shown hands' hole cards at 1194x834 and 390x844.
// Measures what is drawn: the on-screen width of each opponent hole card (a card mid-flip is edge-on and only a few px wide),
// checked on every animation frame while the result shows; the settled showdown (end of the result) must show every shown hand.
import { test, expect, type Page, type Browser } from '@playwright/test';

const IPAD = { width: 1194, height: 834 };
const PHONE = { width: 390, height: 844 };

async function enter(p: Page, name: string) {
  await p.goto('/');
  await p.getByTestId('age-ok').click();
  await p.getByTestId('nickname').fill(name);
  await p.getByTestId('signup').click();
  await p.getByTestId('hello').waitFor();
}
const closeModal = async (p: Page) => { await p.keyboard.press('Escape'); await p.locator('.modal-back').waitFor({ state: 'hidden' }); };

// Record, per frame, each opponent hole card: drawn width / layout width, face or back.
async function startRecorder(p: Page) {
  await p.evaluate(() => {
    const w: any = window;
    w.__rev = [];
    const tick = () => {
      const res = document.querySelector('.result');
      if (res) {
        const cards = [...document.querySelectorAll<HTMLElement>('.seat .seat-cards .card')].map((c) => {
          const r = c.getBoundingClientRect();
          const lw = c.offsetWidth;
          const face = c.classList.contains('face');
          const lift = c.querySelector('.card-lift');
          const shown = face && (!lift || +getComputedStyle(lift).opacity > 0.5);
          return { ck: c.getAttribute('data-ck'), face, drawn: lw ? +(r.width / lw).toFixed(2) : 0, shown, onscreen: r.left >= -1 && r.right <= innerWidth + 1 };
        });
        w.__rev.push({ t: Math.round(performance.now()), cards, anims: document.getAnimations().filter((a) => (a.effect as any)?.target?.closest?.('.seat-cards')).length });
      }
      if (!w.__stop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function actor(p: Page, stop: () => boolean) {
  while (!stop()) {
    const turn = await p.waitForFunction(() => {
      const vis = (e: Element | null) => !!e && e.getClientRects().length > 0 && !(e as HTMLButtonElement).disabled;
      if (document.querySelector('.result')) return 'result';
      if (vis(document.querySelector('[data-testid="check"]'))) return 'check';
      if (vis(document.querySelector('[data-testid="call"]'))) return 'call';
      return false;
    }, null, { timeout: 60000 }).then((h) => h.jsonValue()).catch(() => 'x');
    if ((turn !== 'check' && turn !== 'call') || stop()) return;
    await p.getByTestId(turn as string).click().catch(() => {});
    await p.waitForFunction(() => !!document.querySelector('.result') || !(document.querySelector('[data-testid="check"]') || document.querySelector('[data-testid="call"]')), null, { timeout: 10000 }).catch(() => {});
  }
}


// One showdown hand: deal, everyone checks/calls, and each page records every animation frame while its result shows.
async function playShowdown(pages: { name: string; page: Page }[], label: string, problems: string[]) {
  const A = pages[0].page;
  for (const p of pages) await startRecorder(p.page);
  let done = false;
  const deal = A.getByTestId('deal');
  if (await deal.isVisible().catch(() => false)) await deal.click();
  else console.log('DEAL', label, 'next hand starts by itself');
  const actors = pages.map((p) => actor(p.page, () => done));
  await A.locator('.result').first().waitFor({ timeout: 90000 });
  const result = ((await A.locator('.result').first().textContent()) ?? '').trim();
  await A.locator('.result').first().waitFor({ state: 'hidden', timeout: 15000 });
  done = true;
  await Promise.all(actors);
  if (!/ with /.test(result)) problems.push(label + ': hand ended "' + result + '", not at showdown');
  for (const { name, page } of pages) {
    const frames: any[] = await page.evaluate(() => { (window as any).__stop = true; return (window as any).__rev; });
    const vp = page.viewportSize()!;
    const who = label + ' ' + name + ' ' + vp.width + 'x' + vp.height;
    console.log('FRAMES', who, 'result="' + result + '"', JSON.stringify(frames.map((f) => f.t - frames[0].t + ':' + f.cards.map((c: any) => c.drawn + (c.shown ? '' : 'h')).join(','))));
    if (frames.length < 3) { problems.push(who + ': only ' + frames.length + ' result frames recorded'); continue; }
    // The showdown reveal is an animated turn of the card (480 ms flip, by design). The settled showdown is the last
    // recorded frame while the result is still shown: by then every shown hand must be drawn face-up, full width, on screen.
    const last = frames[frames.length - 1];
    if (last.cards.length < 4) problems.push(who + ': only ' + last.cards.length + ' opponent hole cards drawn');
    for (const c of last.cards) {
      if (!c.face) problems.push(who + ': ' + c.ck + ' not a face card at the end of the result');
      if (c.drawn < 0.9) problems.push(who + ': ' + c.ck + ' drawn at ' + c.drawn + ' of its width at the end of the result');
      if (!c.shown) problems.push(who + ': ' + c.ck + ' face not shown at the end of the result');
      if (!c.onscreen) problems.push(who + ': ' + c.ck + ' off screen');
    }
    // and it must stay drawn: no later result frame may go back to edge-on or face-down
    const settledFrom = frames.findIndex((f) => f.cards.length >= 4 && f.cards.every((c: any) => c.face && c.drawn >= 0.9 && c.shown && c.onscreen));
    if (settledFrom < 0) problems.push(who + ': opponent hole cards never drawn face-up while the result showed');
    else frames.slice(settledFrom).forEach((f, i) => {
      if (!f.cards.every((c: any) => c.face && c.drawn >= 0.9 && c.shown && c.onscreen)) problems.push(who + ': frame ' + (settledFrom + i) + ' lost a shown hand after it was drawn');
    });
  }
  for (const p of pages) await p.page.evaluate(() => { (window as any).__stop = false; });
}

test('showdown: every player sees the other shown hole cards drawn face-up at 1194x834 and 390x844', async ({ browser }: { browser: Browser }) => {
  test.setTimeout(180000);
  const ctxs = [];
  const pages: { name: string; page: Page }[] = [];
  const names = ['RevA', 'RevB', 'RevC'];
  const vps = [IPAD, PHONE, IPAD];
  for (let i = 0; i < 3; i++) {
    const ctx = await browser.newContext({ viewport: vps[i], deviceScaleFactor: 1 });
    ctxs.push(ctx);
    pages.push({ name: names[i], page: await ctx.newPage() });
  }
  const [A, B, C] = pages.map((p) => p.page);
  try {
    await enter(A, 'RevA');
    await A.getByTestId('table-name-input').fill('Reveal Test');
    await A.getByTestId('create').click();
    await A.getByTestId('table-name').waitFor();
    await A.getByTestId('menu').click();
    await A.getByTestId('invite-open').click();
    const room = (await A.getByTestId('invite-code').textContent())!.trim();
    await closeModal(A);
    for (const [p, n] of [[B, 'RevB'], [C, 'RevC']] as [Page, string][]) {
      await enter(p, n);
      await p.getByTestId('code-input').fill(room.toLowerCase());
      await p.getByTestId('join').click();
      await p.getByText('Request sent. Waiting for the host to approve you.').waitFor();
    }
    await A.getByTestId('menu').click();
    await A.getByTestId('host-open').click();
    await A.getByTestId('approve-RevB').click();
    await A.getByTestId('approve-RevC').click();
    await closeModal(A);
    await B.getByTestId('table-name').waitFor();
    await C.getByTestId('table-name').waitFor();
    for (let i = 0; i < 3; i++) await pages[i].page.getByTestId('sit-' + i).click();
    await A.getByTestId('stack-2').waitFor();
    const problems: string[] = [];
    // Hand 1: RevA and RevC at 1194x834, RevB at 390x844. Hand 2: sizes swapped, so every player is checked at both sizes.
    await playShowdown(pages, 'hand1', problems);
    for (const [i, vp] of [[0, PHONE], [1, IPAD], [2, PHONE]] as [number, { width: number; height: number }][]) await pages[i].page.setViewportSize(vp);
    await A.locator('.result').first().waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
    await playShowdown(pages, 'hand2', problems);
    expect(problems).toEqual([]);
  } finally {
    for (const c of ctxs) await c.close();
  }
});
