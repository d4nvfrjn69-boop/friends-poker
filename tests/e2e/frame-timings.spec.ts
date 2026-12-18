// 60fps proof for the hosted gate (Paul QA on 162ab2b, item 5c). Records requestAnimationFrame frame intervals while the
// deal, flip and shine motion plays, at 1194x834 and 390x844, and writes median, p95 and dropped-frame counts.
// It does not pass or fail on a frame-rate threshold: the numbers are the proof, printed in the gate log and saved as
// frame-timings/frame-timings-<width>.json for the gate artifact. A loaded machine shows up as dropped frames, not as a pass.
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { handView, showdownView, BOARD } from './card-anim-views.ts';

const SIZES = [{ width: 1194, height: 834 }, { width: 390, height: 844 }];
const FRAME_MS = 1000 / 60;
const DROPPED_MS = FRAME_MS * 1.5; // a frame interval longer than 1.5 frames missed the next vsync

async function setup(page: Page) {
  let sock: any = null, current: any = null;
  await page.routeWebSocket(/\/ws$/, (ws: any) => { sock = ws; ws.onMessage((raw: any) => { const m = JSON.parse(String(raw));
    if (m.t === 'hello') { ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } })); if (current) sock?.send(JSON.stringify({ t: 'table', table: current })); }
    else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' })); }); });
  return { goto: async (v: any) => { current = v; await page.goto('/t/ABCDEFGHIJKLMNOP'); }, show: (v: any) => { current = v; sock?.send(JSON.stringify({ t: 'table', table: v })); } };
}

function percentile(sorted: number[], q: number) {
  if (!sorted.length) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return +sorted[i].toFixed(2);
}

for (const vp of SIZES)
  test('frame timings ' + vp.width + 'x' + vp.height + ': rAF intervals during deal, flip and shine', async ({ browser }) => {
    test.setTimeout(120000);
    const ctx = await browser.newContext({ viewport: vp });
    await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
    const page = await ctx.newPage();
    const t = await setup(page);
    await t.goto(handView(6, 1, []));
    await page.waitForFunction(() => !!document.querySelector('.table-screen'), null, { timeout: 45000 });

    await page.evaluate(() => {
      const w = window as any;
      w.__frames = [];
      w.__rec = true;
      let last = performance.now();
      const tick = (now: number) => {
        if (!w.__rec) return;
        w.__frames.push(now - last);
        last = now;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame((now) => { last = now; requestAnimationFrame(tick); });
    });

    await t.show(handView(6, 2, []));
    await page.waitForTimeout(900);
    await t.show(handView(6, 2, BOARD.slice(0, 3)));
    await page.waitForTimeout(1400);
    await t.show(handView(6, 2, BOARD));
    await page.waitForTimeout(1400);
    await t.show(showdownView(6, 2));
    await page.waitForTimeout(1800);

    const intervals: number[] = await page.evaluate(() => { (window as any).__rec = false; return (window as any).__frames; });
    const sorted = intervals.slice().sort((a, b) => a - b);
    const dropped = intervals.filter((d) => d > DROPPED_MS).length;
    const over34 = intervals.filter((d) => d > 34).length;
    const stats = {
      viewport: vp.width + 'x' + vp.height,
      frames: intervals.length,
      medianMs: percentile(sorted, 0.5),
      p95Ms: percentile(sorted, 0.95),
      maxMs: sorted.length ? +sorted[sorted.length - 1].toFixed(2) : null,
      droppedFrames: dropped,
      droppedOver34Ms: over34,
      droppedRuleMs: +DROPPED_MS.toFixed(2),
      medianFps: sorted.length ? +(1000 / sorted[Math.floor(sorted.length / 2)]).toFixed(1) : null,
      runner: process.env.GITHUB_ACTIONS ? 'github-actions' : 'local',
      os: process.platform,
    };
    mkdirSync('frame-timings', { recursive: true });
    writeFileSync('frame-timings/frame-timings-' + vp.width + '.json', JSON.stringify(stats, null, 2) + '\n');
    console.log('FRAME-TIMING', JSON.stringify(stats));
    expect(intervals.length, 'recorded animation frames').toBeGreaterThan(30);
    await ctx.close();
  });
