// 1194x834 diagnostics only (Dec 18 2026): never changes the pass rule. Writes frame-timings/diag-1194*.json
// and, from a separate Chromium replay of the same motion window, a Chrome performance trace.
import { chromium, type Browser, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { handView, showdownView, BOARD } from './card-anim-views.ts';

async function install(page: Page) {
  await page.evaluate(() => {
    const w = window as any;
    w.__lt = [];
    w.__ltSupported = (PerformanceObserver.supportedEntryTypes ?? []).includes('longtask');
    if (w.__ltSupported) {
      try { new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__lt.push({ start: Math.round(e.startTime), dur: Math.round(e.duration) }); }).observe({ type: 'longtask', buffered: true }); } catch { w.__ltSupported = false; }
    }
    const heavy = ['filter', 'box-shadow', 'backdrop-filter', 'width', 'height', 'top', 'left', 'background-position'];
    w.__samples = [];
    w.__sample = () => {
      const anims = document.getAnimations().map((a: any) => {
        const el: Element | null = a.effect?.target ?? null;
        let props: string[] = [];
        try { props = [...new Set((a.effect?.getKeyframes?.() ?? []).flatMap((k: any) => Object.keys(k)))].filter((k) => !['offset', 'computedOffset', 'easing', 'composite'].includes(k as string)) as string[]; } catch {}
        const name = a.animationName ?? a.transitionProperty ?? a.constructor?.name;
        const desc = el ? el.tagName.toLowerCase() + (el.classList.length ? '.' + [...el.classList].join('.') : '') + (el.getAttribute?.('data-ck') ? '[' + el.getAttribute('data-ck') + ']' : '') : 'none';
        return { name, target: desc, pseudo: a.effect?.pseudoElement ?? null, props, heavy: props.filter((p) => heavy.includes(p)) };
      });
      const counts: Record<string, number> = {};
      for (const a of anims) { const k = a.name + ' @ ' + a.target.replace(/\[.*?\]/, '') + (a.pseudo ?? ''); counts[k] = (counts[k] ?? 0) + 1; }
      w.__samples.push({ t: Math.round(performance.now()), counts, heavy: anims.filter((a: any) => a.heavy.length).map((a: any) => a.name + ' @ ' + a.target + (a.pseudo ?? '') + ' {' + a.heavy.join(',') + '}'), props: anims.map((a: any) => a.name + ':' + a.props.join(',')), total: anims.length });
    };
  });
}

async function sampleLoop(page: Page, on: boolean) {
  await page.evaluate((on) => {
    const w = window as any;
    clearInterval(w.__si);
    if (on) { w.__ltMotionStart = w.__lt.length; w.__sample(); w.__si = setInterval(w.__sample, 150); }
  }, on);
}

const collect = (page: Page) => page.evaluate(() => {
  const w = window as any;
  clearInterval(w.__si);
  const agg: Record<string, number> = {};
  const heavy: Record<string, number> = {};
  const props: Record<string, number> = {};
  for (const s of w.__samples) {
    for (const [k, v] of Object.entries<number>(s.counts)) agg[k] = Math.max(agg[k] ?? 0, v);
    for (const h of s.heavy) heavy[h] = (heavy[h] ?? 0) + 1;
    for (const p of s.props) props[p] = (props[p] ?? 0) + 1;
  }
  return { longTaskSupported: w.__ltSupported, longTasks: w.__lt, samples: w.__samples.length, maxConcurrentByAnimation: agg, heavyAnimated: heavy, animationProps: props, timeline: w.__samples.map((s: any) => ({ t: s.t, total: s.total })) };
});

async function chromeTrace(baseURL: string) {
  const browser: Browser = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] }).catch(() => chromium.launch({ args: ['--disable-gpu'] }));
  try {
    const ctx = await browser.newContext({ viewport: { width: 1194, height: 834 }, baseURL });
    await ctx.addInitScript(() => { localStorage.setItem('fp.age18', 'yes'); localStorage.setItem('fp.session', 'faketoken'); });
    const page = await ctx.newPage();
    let sock: any = null, current: any = handView(6, 1, []);
    await page.routeWebSocket(/\/ws$/, (ws: any) => { sock = ws; ws.onMessage((raw: any) => { const m = JSON.parse(String(raw));
      if (m.t === 'hello') { ws.send(JSON.stringify({ t: 'me', me: { id: 'p0', name: 'Ace', chips: 10000, canClaim: false, tables: [], locker: { owned: [], equipped: {} } } })); if (current) sock?.send(JSON.stringify({ t: 'table', table: current })); }
      else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' })); }); });
    await page.goto('/t/ABCDEFGHIJKLMNOP');
    await page.waitForFunction(() => !!document.querySelector('.table-screen'), null, { timeout: 45000 });
    await page.waitForTimeout(1500);
    const cdp = await ctx.newCDPSession(page);
    const chunks: string[] = [];
    cdp.on('Tracing.dataCollected', (e: any) => { for (const v of e.value ?? []) chunks.push(JSON.stringify(v)); });
    const done = new Promise<void>((res) => cdp.on('Tracing.tracingComplete', () => res()));
    await cdp.send('Tracing.start', { traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink', 'cc'] }, transferMode: 'ReportEvents' });
    const show = (v: any) => { current = v; sock?.send(JSON.stringify({ t: 'table', table: v })); };
    show(handView(6, 2, []));
    await page.waitForTimeout(900);
    show(handView(6, 2, BOARD.slice(0, 3)));
    await page.waitForTimeout(1400);
    show(handView(6, 2, BOARD));
    await page.waitForTimeout(1400);
    show(showdownView(6, 2));
    await page.waitForTimeout(1800);
    await cdp.send('Tracing.end');
    await done;
    mkdirSync('frame-timings', { recursive: true });
    writeFileSync('frame-timings/diag-1194-chrome-trace.json', '[' + chunks.join(',') + ']');
    await ctx.close();
    return 'ok';
  } finally { await browser.close(); }
}

/** Runs after the WebKit measurement. Failures here are recorded, never asserted. */
export async function diagnose1194(page: Page, baseURL: string, motionIntervals: number[]) {
  const out: any = { motionIntervalsMs: motionIntervals.map((x) => Math.round(x)) };
  try { out.webkit = await collect(page); } catch (e) { out.webkitError = String(e); }
  try { out.chromeTrace = await chromeTrace(baseURL); } catch (e) { out.chromeTrace = 'failed: ' + String(e).slice(0, 300); }
  mkdirSync('frame-timings', { recursive: true });
  writeFileSync('frame-timings/diag-1194.json', JSON.stringify(out, null, 2) + '\n');
  console.log('FRAME-DIAG', JSON.stringify({ longTaskSupported: out.webkit?.longTaskSupported, longTasks: out.webkit?.longTasks?.length, maxConcurrentByAnimation: out.webkit?.maxConcurrentByAnimation, heavyAnimated: out.webkit?.heavyAnimated, chromeTrace: out.chromeTrace }));
}

export { install as installDiag1194, sampleLoop as sampleDiag1194 };
