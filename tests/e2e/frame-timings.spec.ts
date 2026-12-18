// Frame pacing for the hosted gate (Paul QA on 162ab2b, item 5c; gate 50263277503 went 10/12 with this spec failing on
// gates 4 and 7 because it only counted frames: "recorded animation frames" > 30, got 24 and 25).
// In the same browser and viewport it measures two things with requestAnimationFrame:
//   1. control: an empty page running only an empty rAF loop (what this runner can deliver at all),
//   2. app: the table during the deal, flip and shine motion, and the idle table (levitation, bezel shimmer, glow).
// Both are printed (FRAME-TIMING) and saved to frame-timings/frame-timings-<width>.json for the gate artifact.
// Pass rule, pacing against the control, not a frame count: the app's median frame interval must be at most
// max(1.5 x control median, control median + 4 ms), for the motion window and for the idle table.
// The hosted runner has no GPU (software rendering) and is not a phone, so a pass means "the app keeps up with what this
// runner can draw", not "60 fps on a phone". Whether the control itself reaches 60 fps is recorded as controlAt60.
import { test, expect, type Browser, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { handView, showdownView, BOARD } from './card-anim-views.ts';
import { diagnose1194, installDiag1194, sampleDiag1194 } from './frame-diag.ts';

const SIZES = [{ width: 1194, height: 834 }, { width: 390, height: 844 }];
const FRAME_MS = 1000 / 60;
const DROPPED_MS = FRAME_MS * 1.5; // a frame interval longer than 1.5 frames missed the next vsync
const PACE = { medianFactor: 1.5, medianSlackMs: 4 };
const CONTROL_MS = 3000;
const IDLE_MS = 2500;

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

function summarize(intervals: number[]) {
  const sorted = intervals.slice().sort((a, b) => a - b);
  const medianMs = percentile(sorted, 0.5);
  return {
    frames: intervals.length,
    medianMs,
    p95Ms: percentile(sorted, 0.95),
    maxMs: sorted.length ? +sorted[sorted.length - 1].toFixed(2) : null,
    droppedFrames: intervals.filter((d) => d > DROPPED_MS).length,
    droppedOver34Ms: intervals.filter((d) => d > 34).length,
    medianFps: medianMs ? +(1000 / medianMs).toFixed(1) : null,
  };
}

async function startRecording(page: Page) {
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
}
const stopRecording = (page: Page): Promise<number[]> => page.evaluate(() => { (window as any).__rec = false; return (window as any).__frames; });

async function measureControl(browser: Browser, vp: { width: number; height: number }) {
  const ctx = await browser.newContext({ viewport: vp });
  const page = await ctx.newPage();
  await page.setContent('<!doctype html><html><body style="margin:0;background:#123"></body></html>');
  await page.waitForTimeout(300);
  await startRecording(page);
  await page.waitForTimeout(CONTROL_MS);
  const out = summarize(await stopRecording(page));
  await ctx.close();
  return out;
}

const medianLimit = (controlMedian: number) => +Math.max(controlMedian * PACE.medianFactor, controlMedian + PACE.medianSlackMs).toFixed(2);

for (const vp of SIZES)
  test('frame timings ' + vp.width + 'x' + vp.height + ': rAF pacing during deal, flip and shine, against an empty rAF control', async ({ browser, baseURL }) => {
    test.setTimeout(150000);
    const control = await measureControl(browser, vp);

    const ctx = await browser.newContext({ viewport: vp });
    await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
    const page = await ctx.newPage();
    const t = await setup(page);
    await t.goto(handView(6, 1, []));
    await page.waitForFunction(() => !!document.querySelector('.table-screen'), null, { timeout: 45000 });
    await page.waitForTimeout(1500);
    const diag = vp.width === 1194;
    if (diag) { await installDiag1194(page); await sampleDiag1194(page, true); }

    await startRecording(page);
    await t.show(handView(6, 2, []));
    await page.waitForTimeout(900);
    await t.show(handView(6, 2, BOARD.slice(0, 3)));
    await page.waitForTimeout(1400);
    await t.show(handView(6, 2, BOARD));
    await page.waitForTimeout(1400);
    await t.show(showdownView(6, 2));
    await page.waitForTimeout(1800);
    const motionIntervals = await stopRecording(page);
    const motion = summarize(motionIntervals);
    if (diag) await sampleDiag1194(page, false);

    await page.waitForFunction(() => !document.querySelector('.card[data-anim], .card-trail, .pot-chip'), null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(500);
    await startRecording(page);
    await page.waitForTimeout(IDLE_MS);
    const idle = summarize(await stopRecording(page));

    const limit = control.medianMs ? medianLimit(control.medianMs) : null;
    const stats = {
      viewport: vp.width + 'x' + vp.height,
      control,
      motion,
      idle,
      medianLimitMs: limit,
      paceRule: 'app median <= max(' + PACE.medianFactor + ' x control median, control median + ' + PACE.medianSlackMs + ' ms)',
      droppedRuleMs: +DROPPED_MS.toFixed(2),
      controlAt60: control.medianMs !== null && control.medianMs <= DROPPED_MS,
      motionAt60: motion.medianMs !== null && motion.medianMs <= DROPPED_MS,
      runner: process.env.GITHUB_ACTIONS ? 'github-actions' : 'local',
      os: process.platform,
      // kept for comparison with the 43ac59e artifact shape (motion window)
      frames: motion.frames,
      medianMs: motion.medianMs,
      p95Ms: motion.p95Ms,
    };
    mkdirSync('frame-timings', { recursive: true });
    writeFileSync('frame-timings/frame-timings-' + vp.width + '.json', JSON.stringify(stats, null, 2) + '\n');
    console.log('FRAME-TIMING', JSON.stringify(stats));
    if (diag) await diagnose1194(page, baseURL!, motionIntervals); // before the asserts, so a failing run still uploads its diagnostics
    expect(control.frames, 'control recorded frames').toBeGreaterThan(30);
    expect(motion.frames, 'app recorded frames during motion').toBeGreaterThan(0);
    expect(idle.frames, 'app recorded frames on the idle table').toBeGreaterThan(0);
    expect(motion.medianMs!, 'motion median frame interval vs control').toBeLessThanOrEqual(limit!);
    expect(idle.medianMs!, 'idle table median frame interval vs control').toBeLessThanOrEqual(limit!);
    await ctx.close();
  });
