// Cartoon style art sweep (#30/#31/#34): every style x 390x844, 360x780, 834x1194, 1194x834 x 3-9 players x deal / showdown / won.
// Per state: the checklist overlap/clipping/on-screen checks, chip stacks, hero head, card/tag clearance, every face-up rank >= 13px,
// every visible text >= 11px, every image loaded, the style's own art in use (avatars, player back, card back, chips),
// and over the whole run zero console errors and zero failed (4xx/5xx) requests. ART_SHOTS=<dir> also saves screenshots.
import { test, expect } from '@playwright/test';
import { fakeTable, resultTable, showdownAll } from './fake-table.ts';
import { checklistProblems, seatStackProblems, heroHeadProblems, tagClearanceProblems } from './layout.ts';
import fs from 'node:fs';

const STYLES = ['toon-ink', 'bubble-bounce', 'sticker-comic'];
const SIZES = [{ width: 390, height: 844 }, { width: 360, height: 780 }, { width: 834, height: 1194 }, { width: 1194, height: 834 }];
const SHOTS = process.env.ART_SHOTS || '';

for (const style of STYLES) for (const vp of SIZES)
  test('style art sweep ' + style + ' ' + vp.width + 'x' + vp.height, async ({ browser }) => {
    test.setTimeout(420000);
    const ctx = await browser.newContext({ viewport: vp });
    await ctx.addInitScript((st) => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); localStorage.setItem('fp.style.p0', st); }, style);
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('response', (r) => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
    page.on('requestfailed', (r) => errors.push('failed ' + r.url()));
    let sock: any = null, current: any = null;
    await page.routeWebSocket(/\/ws$/, (ws: any) => { sock = ws; ws.onMessage((raw: any) => { const m = JSON.parse(String(raw));
      if (m.t === 'hello') { ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } })); if (current) sock?.send(JSON.stringify({ t: 'table', table: current })); }
      else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' })); }); });
    const show = (v: any) => { current = v; sock?.send(JSON.stringify({ t: 'table', table: v })); };
    await page.goto('/t/ABCDEFGHIJKLMNOP');
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.style ?? '')).toBe(style);
    const problems: string[] = [];
    let states = 0;
    for (let n = 3; n <= 9; n++) for (const phase of ['deal', 'showdown', 'won']) {
      const v: any = phase === 'deal' ? fakeTable(n, 5000, true) : phase === 'showdown' ? showdownAll(n) : resultTable(n, 'hero');
      show(fakeTable(n, 0, false)); await page.waitForTimeout(250);
      show(v); await page.waitForTimeout(900);
      const tag = style + ' ' + vp.width + 'x' + vp.height + ' ' + n + 'p ' + phase;
      states++;
      problems.push(...(await checklistProblems(page, tag)), ...(await seatStackProblems(page, tag)), ...(await heroHeadProblems(page, tag)), ...(await tagClearanceProblems(page, tag)));
      problems.push(...(await page.evaluate(({ tag, style }) => {
        const out: string[] = [];
        const vis = (e: Element) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05; };
        for (const c of [...document.querySelectorAll('.card.face')].filter(vis)) {
          const cr = c.querySelector('.cr');
          const px = cr && vis(cr) ? parseFloat(getComputedStyle(cr).fontSize) : 0;
          if (px < 13) out.push(tag + ': card ' + (c as HTMLElement).dataset.card + ' rank ' + px + 'px (need 13, drawn and visible)');
          if (c.querySelector('img')) out.push(tag + ': card ' + (c as HTMLElement).dataset.card + ' shows image art instead of the style face');
          const r = c.getBoundingClientRect();
          if (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) out.push(tag + ': card ' + (c as HTMLElement).dataset.card + ' off screen');
        }
        for (const e of [...document.querySelectorAll('.table-screen *')].filter(vis)) {
          const own = [...e.childNodes].some((x) => x.nodeType === 3 && (x.textContent ?? '').trim());
          if (!own) continue;
          const fs = parseFloat(getComputedStyle(e).fontSize);
          const isRankOrSuit = e.matches('.card *');
          if (!isRankOrSuit && fs < 11) out.push(tag + ': text "' + (e.textContent ?? '').trim().slice(0, 20) + '" is ' + fs + 'px (need 11)');
        }
        for (const s of [...document.querySelectorAll('.seat:not(.empty), .hero-back, .hero-cards, .seat > .bust')].filter(vis)) {
          const r = s.getBoundingClientRect();
          if (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) out.push(tag + ': ' + (s as HTMLElement).className.toString().slice(0, 30) + ' off screen [' + [r.left, r.top, r.right, r.bottom].map(Math.round) + ']');
        }
        for (const img of [...document.querySelectorAll('.table-screen img')] as HTMLImageElement[]) {
          if (!vis(img)) continue;
          if (!img.complete || img.naturalWidth === 0) out.push(tag + ': image ' + img.getAttribute('src') + ' did not load');
          const src = img.getAttribute('src') ?? '';
          if (!src.startsWith('/styles/' + style + '/')) out.push(tag + ': image ' + src + ' is not ' + style + ' art');
        }
        const back = getComputedStyle(document.documentElement).getPropertyValue('--card-face-image');
        if (!back.includes('/styles/' + style + '/card_face.svg')) out.push(tag + ': card face art is not ' + style);
        return out;
      }, { tag, style })));
      if (SHOTS && ((vp.width === 1194 && n === 9 && phase === 'showdown') || (vp.width === 390 && n === 6))) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: SHOTS + '/' + (vp.width === 1194 ? 'ipad' : 'phone') + '-' + n + 'p-' + phase + '-' + style + '.png' });
      }
    }
    if (process.env.ART_REPORT) { fs.mkdirSync(process.env.ART_REPORT, { recursive: true }); fs.writeFileSync(process.env.ART_REPORT + '/' + style + '-' + vp.width + 'x' + vp.height + '.json', JSON.stringify({ states, problems: [...new Set(problems)], errors }, null, 1)); }
    expect(states).toBe(21);
    expect([...new Set(problems)]).toEqual([]);
    expect(errors).toEqual([]);
    await ctx.close();
  });
