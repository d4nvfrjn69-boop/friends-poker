// Paul r1 (pack 0507) regressions:
//  #1 every visible form control (input, select, textarea) shows text at >= 4.5:1 against its own background, measured
//     from rendered pixels (normal, focus and disabled states), at every phone/iPad size.
//  #2 the Style Shop header: no two header items overlap, every item is on screen, and the tagline text is not clipped.
// The app is English only (no ES strings), so this runs in EN.
import { test, expect, type Page, type Browser } from '@playwright/test';

const SIZES = [
  { width: 390, height: 844 },
  { width: 360, height: 780 },
  { width: 1194, height: 834 },
  { width: 834, height: 1194 },
  { width: 844, height: 390 },
];
const MIN_CONTRAST = 4.5;

type Ctl = { id: string; tag: string; type: string; disabled: boolean; box: { x: number; y: number; w: number; h: number } };

async function controls(page: Page): Promise<Ctl[]> {
  return page.evaluate(() => {
    const out: Ctl[] = [];
    document.querySelectorAll<HTMLElement>('input, select, textarea').forEach((el, i) => {
      const type = (el as HTMLInputElement).type ?? '';
      if (['checkbox', 'radio', 'range', 'hidden', 'submit', 'button'].includes(type)) return;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width < 4 || r.height < 4 || cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return;
      out.push({
        id: el.getAttribute('data-testid') ?? `${el.tagName.toLowerCase()}#${i}`,
        tag: el.tagName.toLowerCase(),
        type,
        disabled: (el as HTMLInputElement).disabled,
        box: { x: r.x, y: r.y, w: r.width, h: r.height },
      });
    });
    return out;
  });
}

const lum = (r: number, g: number, b: number) => {
  const f = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};

/** Rendered-pixel contrast: decode the element screenshot, take the most common colour as the background and the
 *  median of the pixels farthest from it (the glyph cores) as the text. Needs >= 4 text pixels, else reports no text. */
async function pixelContrast(page: Page, png: Buffer) {
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    // inset by 4px to skip the border and rounded corners
    const x0 = 4, y0 = 4, w = Math.max(1, c.width - 8), h = Math.max(1, c.height - 8);
    const d = ctx.getImageData(x0, y0, w, h).data;
    const counts = new Map<number, number>();
    for (let i = 0; i < d.length; i += 4) {
      const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    let bg = 0, best = -1;
    for (const [k, n] of counts) if (n > best) { best = n; bg = k; }
    const bgc = [(bg >> 16) & 255, (bg >> 8) & 255, bg & 255];
    const px: { dist: number; rgb: number[] }[] = [];
    for (let i = 0; i < d.length; i += 4) {
      const rgb = [d[i], d[i + 1], d[i + 2]];
      px.push({ dist: Math.hypot(rgb[0] - bgc[0], rgb[1] - bgc[1], rgb[2] - bgc[2]), rgb });
    }
    px.sort((a, b) => b.dist - a.dist);
    const far = px.filter((p) => p.dist > 60);
    if (far.length < 4) return { ratio: 0, textPx: far.length, bg: bgc, fg: null as number[] | null };
    const core = far.slice(0, Math.max(4, Math.floor(far.length * 0.3)));
    const med = (j: number) => core.map((p) => p.rgb[j]).sort((a, b) => a - b)[Math.floor(core.length / 2)];
    const fg = [med(0), med(1), med(2)];
    const L = (p: number[]) => {
      const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(p[0]) + 0.7152 * f(p[1]) + 0.0722 * f(p[2]);
    };
    const [a, b] = [L(fg), L(bgc)].sort((x, y) => y - x);
    return { ratio: (a + 0.05) / (b + 0.05), textPx: far.length, bg: bgc, fg };
  }, png.toString('base64'));
}

async function measureAll(page: Page, label: string, problems: string[], log: string[]) {
  const list = await controls(page);
  for (const c of list) {
    const vp = page.viewportSize()!;
    await page.locator(`[data-testid="${c.id}"]`).scrollIntoViewIfNeeded().catch(() => {});
    c.box = await page.evaluate((id) => { const e = document.querySelector(`[data-testid="${id}"]`)!; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, c.id).catch(() => c.box);
    const clip = {
      x: Math.max(0, c.box.x),
      y: Math.max(0, c.box.y),
      width: Math.min(c.box.w, vp.width - Math.max(0, c.box.x)),
      height: Math.min(c.box.h, vp.height - Math.max(0, c.box.y)),
    };
    // drop the right 36px of a select: the native dropdown arrow is dark and would stand in for the value text
    if (c.tag === 'select') clip.width = Math.max(8, clip.width - 36);
    if (clip.width < 8 || clip.height < 8) {
      problems.push(`${label} ${c.id}: control off screen or clipped`);
      continue;
    }
    const png = await page.screenshot({ clip });
    const m = await pixelContrast(page, png);
    log.push(`${label} ${c.id} (${c.tag}${c.disabled ? ',disabled' : ''}): ${m.ratio.toFixed(2)} fg=${m.fg} bg=${m.bg} textPx=${m.textPx}`);
    if (m.ratio < MIN_CONTRAST) problems.push(`${label} ${c.id}: contrast ${m.ratio.toFixed(2)} < ${MIN_CONTRAST}`);
  }
  return list.length;
}

async function headerProblems(page: Page, label: string) {
  return page.evaluate((label) => {
    const probs: string[] = [];
    const hdr = document.querySelector<HTMLElement>('.shop .topbar');
    if (!hdr) return [`${label}: shop header missing`];
    const items: { name: string; r: DOMRect }[] = [];
    const walk = (el: Element) => {
      for (const ch of Array.from(el.children)) {
        const cs = getComputedStyle(ch);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const tag = ch.tagName.toLowerCase();
        if (['button', 'h1', 'a'].includes(tag) || ch.classList.contains('tagline') || ch.classList.contains('badge')) {
          items.push({ name: ch.getAttribute('data-testid') ?? (ch.textContent ?? tag).trim().slice(0, 30) ?? tag, r: ch.getBoundingClientRect() });
        } else walk(ch);
      }
    };
    walk(hdr);
    if (items.length < 4) probs.push(`${label}: expected >= 4 header items, found ${items.length}`);
    const vw = window.innerWidth;
    for (const it of items) {
      if (it.r.left < -0.5 || it.r.right > vw + 0.5 || it.r.width < 1) probs.push(`${label}: "${it.name}" off screen (${it.r.left.toFixed(1)}..${it.r.right.toFixed(1)} of ${vw})`);
    }
    for (let i = 0; i < items.length; i++)
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i].r, b = items[j].r;
        const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ox > 0.5 && oy > 0.5) probs.push(`${label}: "${items[i].name}" overlaps "${items[j].name}" by ${ox.toFixed(1)}x${oy.toFixed(1)}`);
      }
    // tagline text itself: every text rect must sit inside the tagline box and not touch another header item
    const tl = hdr.querySelector<HTMLElement>('[data-testid="shop-tagline"]');
    if (!tl) probs.push(`${label}: tagline missing`);
    else {
      const range = document.createRange();
      range.selectNodeContents(tl);
      const trs = Array.from(range.getClientRects());
      const tb = tl.getBoundingClientRect();
      if (!trs.length) probs.push(`${label}: tagline has no rendered text`);
      for (const t of trs) {
        if (t.left < tb.left - 0.5 || t.right > tb.right + 0.5) probs.push(`${label}: tagline text spills out of its box`);
        for (const it of items) {
          if (it.r === tb || (Math.abs(it.r.left - tb.left) < 0.5 && Math.abs(it.r.top - tb.top) < 0.5)) continue;
          const ox = Math.min(t.right, it.r.right) - Math.max(t.left, it.r.left);
          const oy = Math.min(t.bottom, it.r.bottom) - Math.max(t.top, it.r.top);
          if (ox > 0.5 && oy > 0.5) probs.push(`${label}: tagline text overlaps "${it.name}"`);
        }
      }
      // words must stay whole: no text line narrower than the longest word, and at most 3 lines
      const words = (tl.textContent ?? '').trim().split(/\s+/);
      const probe = document.createElement('span');
      probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;';
      const cs = getComputedStyle(tl);
      probe.style.font = cs.font;
      tl.appendChild(probe);
      let longest = 0;
      for (const w of words) { probe.textContent = w; longest = Math.max(longest, probe.getBoundingClientRect().width); }
      probe.remove();
      for (const t of trs) if (t.width < longest - 0.5) probs.push(`\${label}: tagline breaks inside a word (line \${t.width.toFixed(1)}px < word \${longest.toFixed(1)}px)`);
      if (trs.length > 3) probs.push(`\${label}: tagline wraps onto \${trs.length} lines`);
      if (tl.scrollWidth > tl.clientWidth + 1) probs.push(`${label}: tagline clipped (scrollWidth ${tl.scrollWidth} > ${tl.clientWidth})`);
    }
    return probs;
  }, label);
}

for (const vp of SIZES) {
  const size = `${vp.width}x${vp.height}`;
  test(`form controls contrast >= 4.5:1 and shop header no overlap at ${size}`, async ({ browser }: { browser: Browser }) => {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
    const problems: string[] = [];
    const log: string[] = [];
    let seen = 0;

    // gate screen: nickname input (empty -> placeholder, then filled)
    await page.goto('/');
    await page.getByTestId('age-ok').click();
    seen += await measureAll(page, `${size} gate/placeholder`, problems, log);
    await page.getByTestId('nickname').fill('Kim');
    seen += await measureAll(page, `${size} gate/filled`, problems, log);
    await page.getByTestId('nickname').focus();
    seen += await measureAll(page, `${size} gate/focus`, problems, log);
    await page.getByTestId('signup').click();
    await expect(page.getByTestId('hello')).toBeVisible();

    // lobby incl. Sit & Go create panel (Players select)
    await expect(page.getByTestId('sng-seats')).toBeVisible();
    seen += await measureAll(page, `${size} lobby`, problems, log);
    await page.getByTestId('sng-seats').focus();
    seen += await measureAll(page, `${size} lobby/select-focus`, problems, log);
    await page.getByTestId('sng-name-input').focus();
    // disabled state, rendered: disable each control in the DOM, measure, restore
    await page.evaluate(() => document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select, textarea').forEach((e) => (e.disabled = true)));
    seen += await measureAll(page, `${size} lobby/disabled`, problems, log);
    await page.evaluate(() => document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select, textarea').forEach((e) => (e.disabled = false)));
    // option colours (the native list itself is drawn by the browser; check its declared colours)
    const opt = await page.getByTestId('sng-seats').locator('option').first().evaluate((o) => {
      const cs = getComputedStyle(o);
      return { color: cs.color, bg: cs.backgroundColor, scheme: getComputedStyle(o.parentElement!).colorScheme };
    });
    log.push(`${size} option: ${JSON.stringify(opt)}`);

    // avatar picker name input
    await page.goto('/avatar');
    await expect(page.getByTestId('picker-name')).toBeVisible();
    seen += await measureAll(page, `${size} avatar`, problems, log);

    // shop header
    await page.goto('/shop');
    await expect(page.getByTestId('shop-tagline')).toBeVisible();
    problems.push(...(await headerProblems(page, `${size} shop header`)));
    await page.getByTestId('cart-open').click();
    await page.waitForTimeout(200);
    seen += await measureAll(page, `${size} cart`, problems, log);

    console.log(log.join('\n'));
    expect(seen, 'form controls were measured').toBeGreaterThan(6);
    expect(problems).toEqual([]);
    expect(errors).toEqual([]);
    await ctx.close();
  });
}
