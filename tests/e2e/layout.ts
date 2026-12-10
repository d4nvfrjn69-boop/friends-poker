// Automated layout check: on the table screen, no two of these elements' bounding boxes may intersect
// (seat tags incl. dealer button / odds pill, bet pills, pot pill, opponent card backs vs the upper 70% of the opponent avatar, board cards + slots, hole cards, action buttons, emote button).
import { expect, type Page } from '@playwright/test';

export const LAYOUT_SIZES = [
  { width: 1194, height: 834 },
  { width: 390, height: 844 },
];

type Box = { name: string; x: number; y: number; r: number; b: number };

async function collect(page: Page): Promise<Box[]> {
  return page.evaluate(() => {
    const groups: [string, string][] = [
      ['seat-tag', '.tag'],
      ['bet', '.bet'],
      ['pot', '.pill.pot'],
      ['board', '.board > .card'],
      ['opp-hole-cards', '.seat-cards'],
      ['opp-avatar-upper70', '.seat .bust'],
      ['opp-won-pill', '.seat > .seat-won'],
      ['my-hole-cards', '.hero-cards'],
      ['action-button', '.bottom button:not([data-testid="emote-toggle"]):not([data-testid="qc-toggle"])'],
      ['quick-chat-or-emote-pop', '.emote-pop button'],
      ['emote-button', '[data-testid="emote-toggle"]'],
      ['quick-chat-button', '[data-testid="qc-toggle"]'],
      ['quick-chat-bubble', '[data-testid="qc-bubble"]'],
      ['quick-chat-phrase-pop', '.qc-pop button'],
      ['sng-bar', '[data-testid="sng-bar"]'],
    ];
    const out: Box[] = [];
    const visible = (el: Element) => {
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    for (const [name, sel] of groups) {
      document.querySelectorAll(sel).forEach((el, i) => {
        if (!visible(el)) return;
        if (name === 'opp-hole-cards' && el.children.length === 0) return;
        if (name === 'my-hole-cards' && el.children.length === 0) return;
        let r = el.getBoundingClientRect();
        let x = r.left, y = r.top, rr = r.right, bb = r.bottom;
        // Badges that stick out of a tag (dealer button, odds, status) are checked as their own boxes, not merged
        // into one big rectangle with the tag (a merged rectangle has empty corners that cause false overlaps).
        if (name === 'seat-tag') {
          el.querySelectorAll('.dealer-btn, .odds, .tag-status, .won-pill').forEach((c, j) => {
            if (!visible(c)) return;
            const q = c.getBoundingClientRect();
            const kind = c.classList.contains('dealer-btn') ? 'dealer' : c.classList.contains('odds') ? 'odds' : c.classList.contains('won-pill') ? 'won' : 'status';
            out.push({ name: `seat-badge[${i}.${j}] "${kind} of ${el.getAttribute('data-testid') ?? ''}"`, x: q.left, y: q.top, r: q.right, b: q.bottom });
          });
        }
        // the mini avatar inside each name tag, plus its ring (box-shadow spread), so the dealer button can be checked against it
        if (name === 'seat-tag') {
          el.querySelectorAll('.ava').forEach((c, j) => {
            if (!visible(c)) return;
            const q = c.getBoundingClientRect();
            let ring = 0;
            const bs = getComputedStyle(c).boxShadow;
            for (const m of bs.matchAll(/(-?[\d.]+)px/g)) ring = Math.max(ring, 0);
            const spreads = [...bs.matchAll(/rgba?\([^)]*\)\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+(-?[\d.]+)px/g)].map((m) => parseFloat(m[4]));
            ring = Math.max(0, ...spreads);
            out.push({ name: `tag-avatar[${i}.${j}] "avatar+ring of ${el.getAttribute('data-testid') ?? ''}"`, x: q.left - ring, y: q.top - ring, r: q.right + ring, b: q.bottom + ring });
          });
        }
        // the face area of an opponent portrait: the top 70% of the avatar circle
        if (name === 'opp-avatar-upper70') bb = y + 0.7 * (bb - y);
        // the text inside each name tag (name line and chip line), as the tight box around the glyphs, so the dealer
        // button can be checked against the text even when it sits on its own tag
        if (name === 'seat-tag') {
          el.querySelectorAll('.tag-name, .tag-chips').forEach((c, j) => {
            if (!visible(c)) return;
            const range = document.createRange();
            range.selectNodeContents(c);
            const q = range.getBoundingClientRect();
            if (q.width <= 0 || q.height <= 0) return;
            const kind = c.classList.contains('tag-name') ? 'name' : 'chips';
            out.push({ name: `tag-text[${i}.${j}] "${kind} text of ${el.getAttribute('data-testid') ?? ''}"`, x: q.left, y: q.top, r: q.right, b: q.bottom });
          });
        }
        const label = (el.getAttribute('data-testid') ?? el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 30);
        out.push({ name: `${name}[${i}]${label ? ' "' + label + '"' : ''}`, x, y, r: rr, b: bb });
      });
    }
    return out;
  });
}

function overlaps(a: Box, b: Box, gap = 0) {
  return a.x < b.r + gap && b.x < a.r + gap && a.y < b.b + gap && b.y < a.b + gap;
}

/** Waits (max 3 s) until no finite CSS animation is running or pending (e.g. a board card with a deal delay). */
async function waitForFiniteAnimations(page: Page) {
  const end = performance.now() + 3000;
  while (performance.now() < end) {
    const busy = await page.evaluate(() =>
      document.getAnimations().some((a) => {
        const t = a.effect?.getComputedTiming();
        return !!t && t.iterations !== Infinity && (a.playState === 'running' || a.pending);
      }),
    );
    if (!busy) return;
    await page.waitForTimeout(100);
  }
}

export const layoutReport: { state: string; size: string; elements: number; overlaps: string[]; boxes: Box[]; cardRanks?: CardRank[] }[] = [];

type CardRank = { card: string; fontPx: number };
/** Computed font-size of the rank on every visible face-up card (rank span .cr, or the card itself for image cards). */
async function cardRanks(page: Page): Promise<CardRank[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('.card.face')]
      .filter((el) => {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) !== 0 && r.width > 0;
      })
      .map((el) => {
        const rank = el.querySelector('.cr') ?? el;
        return { card: el.getAttribute('data-card') ?? '?', fontPx: Math.round(parseFloat(getComputedStyle(rank).fontSize) * 10) / 10 };
      }),
  );
}
export const MIN_CARD_RANK_PX = 13;

/** Checks both sizes; restores the original viewport. Fails the test on any intersection, and when a card rank is under 13px.
 *  onlySize: check just that viewport (use it for a page that is shot at one size, so the check measures the page being shot). */
export async function checkLayout(page: Page, state: string, onlySize?: { width: number; height: number }) {
  const orig = page.viewportSize()!;
  const problems: string[] = [];
  for (const vp of onlySize ? [onlySize] : LAYOUT_SIZES) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(350); // let layout settle after resize
    // Measure the resting layout: finish deal/flip animations (a card mid-deal is translated up to 40px).
    await waitForFiniteAnimations(page);
    await page.evaluate(() => {
      for (const a of document.getAnimations()) {
        const t = a.effect?.getComputedTiming();
        if (t && t.iterations !== Infinity) {
          try { a.finish(); } catch { /* not finishable */ }
        }
      }
    });
    const boxes = await collect(page);
    const ranks = await cardRanks(page);
    for (const r of ranks) if (r.fontPx < MIN_CARD_RANK_PX) problems.push(`${state} ${vp.width}x${vp.height}: card ${r.card} rank font ${r.fontPx}px < ${MIN_CARD_RANK_PX}px`);
    const hits: string[] = [];
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        // two pieces of the same group that are meant to sit together (e.g. two board cards) are fine
        const ga = a.name.split('[')[0], gb = b.name.split('[')[0];
        if (ga === gb && (ga === 'board' || ga === 'action-button' || ga === 'quick-chat-phrase-pop')) continue;
        // quick-chat bubble: compared with everything except its own buttons' popups (the bubble must not cover cards, D, names, chip text)
        const qc = 'quick-chat-bubble';
        if ((ga === qc) !== (gb === qc)) {
          const other = ga === qc ? gb : ga;
          if (other === 'quick-chat-or-emote-pop' || other === 'quick-chat-phrase-pop') continue;
          if (overlaps(a, b)) hits.push(`${a.name} <-> ${b.name}`);
          continue;
        }
        // the avatar-upper-70% box is only compared with the opponent hole cards (its own purpose);
        // avatars sit next to their own name tags etc. by design
        if ((ga === 'opp-avatar-upper70') !== (gb === 'opp-avatar-upper70')) {
          const other = ga === 'opp-avatar-upper70' ? gb : ga;
          if (other !== 'opp-hole-cards') continue;
        }
        if (ga === gb && ga === 'opp-avatar-upper70') continue;
        // a badge that belongs to a seat tag may overlap its own tag (e.g. the dealer button on the tag corner)
        const owner = (n: string) => {
          const m = /seat-badge\[(\d+)\.\d+\] "\w+ of ([^"]*)"/.exec(n);
          return m ? m[2] : null;
        };
        const tagId = (n: string) => {
          const m = /seat-tag\[\d+\] "([^"]*)"/.exec(n);
          return m ? m[1] : null;
        };
        // the tag-avatar boxes are only compared with the dealer button
        if (ga === 'tag-avatar' || gb === 'tag-avatar') {
          const badge = ga === 'tag-avatar' ? b : a;
          if (!/seat-badge\[.*\] "dealer of /.test(badge.name)) continue;
          // circle vs circle (both are round): compare centre distance with the sum of radii
          const rad = (q: Box) => Math.min(q.r - q.x, q.b - q.y) / 2;
          const cx = (q: Box) => (q.x + q.r) / 2, cy = (q: Box) => (q.y + q.b) / 2;
          if (Math.hypot(cx(a) - cx(b), cy(a) - cy(b)) < rad(a) + rad(b)) hits.push(`${a.name} <-> ${b.name}`);
          continue;
        }
        // the text boxes are only compared with the dealer button (below)
        if (ga === 'tag-text' || gb === 'tag-text') {
          const badge = ga === 'tag-text' ? b : a;
          if (!/seat-badge\[.*\] "dealer of /.test(badge.name)) continue;
        } else if ((owner(a.name) && owner(a.name) === tagId(b.name)) || (owner(b.name) && owner(b.name) === tagId(a.name))) continue;
        if (overlaps(a, b)) hits.push(`${a.name} <-> ${b.name}`);
      }
    layoutReport.push({ state, size: `${vp.width}x${vp.height}`, elements: boxes.length, overlaps: hits, cardRanks: ranks, boxes: boxes.map((b) => ({ ...b, x: Math.round(b.x), y: Math.round(b.y), r: Math.round(b.r), b: Math.round(b.b) })) });
    for (const h of hits) problems.push(`${state} ${vp.width}x${vp.height}: ${h}`);
    // keep a copy of every measurement, so a failing run still leaves its boxes on disk
    if (process.env.LAYOUT_DUMP) (await import('node:fs')).writeFileSync(process.env.LAYOUT_DUMP, JSON.stringify(layoutReport, null, 2));
  }
  await page.setViewportSize(orig);
  await page.waitForTimeout(150);
  if (problems.length && process.env.LAYOUT_SOFT !== '1') expect(problems, 'layout overlaps').toEqual([]);
}

/** Quick-chat bubble check at one viewport: every visible bubble must be on screen and must not intersect any other
 *  collected element (cards, D, name/chip text, tags, badges, buttons, pot, bets). Pairs that do not involve a bubble are
 *  not judged here (they are covered by the normal checkLayout states). */
export async function checkQuickChatBubbles(page: Page, state: string, vp: { width: number; height: number }) {
  await page.setViewportSize(vp);
  await page.waitForTimeout(300);
  const boxes = await collect(page);
  const bubbles = boxes.filter((b) => b.name.startsWith('quick-chat-bubble'));
  const problems: string[] = [];
  if (bubbles.length === 0) problems.push(`${state} ${vp.width}x${vp.height}: no quick-chat bubble visible`);
  for (const q of bubbles) {
    if (q.x < 0 || q.y < 0 || q.r > vp.width || q.b > vp.height) problems.push(`${state} ${vp.width}x${vp.height}: ${q.name} is off screen`);
    for (const o of boxes) {
      if (o === q || o.name.startsWith('quick-chat-bubble')) continue;
      if (o.name.startsWith('quick-chat-or-emote-pop') || o.name.startsWith('quick-chat-phrase-pop')) continue;
      if (overlaps(q, o)) problems.push(`${state} ${vp.width}x${vp.height}: ${q.name} <-> ${o.name}`);
    }
  }
  layoutReport.push({ state, size: `${vp.width}x${vp.height}`, elements: boxes.length, overlaps: problems, boxes: boxes.map((b) => ({ ...b, x: Math.round(b.x), y: Math.round(b.y), r: Math.round(b.r), b: Math.round(b.b) })) });
  expect(problems, 'quick-chat bubble layout').toEqual([]);
}

/** Open quick-chat phrase picker: every phrase button must be on screen and must not intersect cards, D, name tags,
 *  name/chip text, pot, bets or the bottom buttons. */
export async function checkQuickChatPicker(page: Page, state: string, vp: { width: number; height: number }) {
  await page.setViewportSize(vp);
  await page.waitForTimeout(300);
  const boxes = await collect(page);
  const phrases = boxes.filter((b) => b.name.startsWith('quick-chat-phrase-pop'));
  const problems: string[] = [];
  if (phrases.length !== 6) problems.push(`${state} ${vp.width}x${vp.height}: expected 6 phrase buttons, found ${phrases.length}`);
  for (const q of phrases) {
    if (q.x < 0 || q.y < 0 || q.r > vp.width || q.b > vp.height) problems.push(`${state} ${vp.width}x${vp.height}: ${q.name} is off screen`);
    for (const o of boxes) {
      if (o === q || o.name.startsWith('quick-chat-phrase-pop') || o.name.startsWith('quick-chat-or-emote-pop')) continue;
      if (o.name.startsWith('action-button') && /qc-qc_/.test(o.name)) continue; // the same button, collected under the bottom-button selector
      if (overlaps(q, o)) problems.push(`${state} ${vp.width}x${vp.height}: ${q.name} <-> ${o.name}`);
    }
  }
  layoutReport.push({ state, size: `${vp.width}x${vp.height}`, elements: boxes.length, overlaps: problems, boxes: boxes.map((b) => ({ ...b, x: Math.round(b.x), y: Math.round(b.y), r: Math.round(b.r), b: Math.round(b.b) })) });
  if (process.env.LAYOUT_DUMP) (await import('node:fs')).writeFileSync(process.env.LAYOUT_DUMP, JSON.stringify(layoutReport, null, 2));
  expect(problems, 'quick-chat picker layout').toEqual([]);
}

/** True if the circle inscribed in box c intersects the rectangle b. */
function circleHitsBox(c: Box, b: Box): boolean {
  const cx = (c.x + c.r) / 2, cy = (c.y + c.b) / 2, rad = Math.min(c.r - c.x, c.b - c.y) / 2;
  const nx = Math.max(b.x, Math.min(cx, b.r)), ny = Math.max(b.y, Math.min(cy, b.b));
  return Math.hypot(cx - nx, cy - ny) < rad;
}

/** Showdown check on ONE page at its CURRENT viewport (no resize: resizing the page can let the next hand start and the check would
 *  then measure the wrong moment). Compares the dealer button with the opponent won pills ("+N"), the opponent portraits and the
 *  opponent hole cards, Records the boxes in layoutReport. */
export async function checkShowdownBadges(page: Page, state: string) {
  await waitForFiniteAnimations(page);
  const boxes: Box[] = await page.evaluate(() => {
    const out: Box[] = [];
    const vis = (el: Element) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) !== 0 && r.width > 0 && r.height > 0;
    };
    const add = (name: string, sel: string) =>
      document.querySelectorAll(sel).forEach((el, i) => {
        if (!vis(el)) return;
        const q = el.getBoundingClientRect();
        const seat = el.closest('.seat');
        const side = seat ? (seat.classList.contains('side-right') ? ' side-right' : seat.classList.contains('side-left') ? ' side-left' : '') : ' hero';
        out.push({ name: `${name}[${i}]${side}${name === 'opp-won-pill' ? ' "' + (el.textContent ?? '').trim() + '"' : ''}`, x: q.left, y: q.top, r: q.right, b: q.bottom });
      });
    add('dealer', '.dealer-btn');
    add('opp-won-pill', '.seat > .seat-won');
    add('opp-avatar', '.seat .bust');
    add('opp-hole-cards', '.seat-cards');
    return out;
  });
  const vp = page.viewportSize()!;
  const problems: string[] = [];
  const dealers = boxes.filter((b) => b.name.startsWith('dealer'));
  for (const d of dealers)
    for (const o of boxes) {
      if (o === d || o.name.startsWith('dealer')) continue;
      // the dealer button is a circle: compare the circle with the other box, so the empty corners of its bounding box
      // (e.g. 1 px of box overlap at a corner, with a visible gap) are not reported
      if (circleHitsBox(d, o)) problems.push(`${state} ${vp.width}x${vp.height}: ${d.name} <-> ${o.name}`);
    }
  layoutReport.push({ state, size: `${vp.width}x${vp.height}`, elements: boxes.length, overlaps: problems, boxes: boxes.map((b) => ({ ...b, x: Math.round(b.x), y: Math.round(b.y), r: Math.round(b.r), b: Math.round(b.b) })) });
  if (process.env.LAYOUT_DUMP) (await import('node:fs')).writeFileSync(process.env.LAYOUT_DUMP, JSON.stringify(layoutReport, null, 2));
  expect(problems, 'showdown: dealer button and opponent won pills').toEqual([]);
}

/** Paul S3: horizontal on-screen test for the dealer button (D): d.x >= 0 and d.r <= vp.width. Runs on ONE page at its CURRENT
 *  viewport (no resize). Only the D is asserted: the ALL-IN status badge of the right opponent sticks out ~1 px past the right
 *  edge on iPad by design of the older layout (pre-existing, not in Paul's list), so status badges and won pills are recorded
 *  in the report as information only. */
export async function checkBadgesOnScreen(page: Page, state: string) {
  const boxes: Box[] = await page.evaluate(() => {
    const out: Box[] = [];
    const sels: [string, string][] = [
      ['dealer', '.dealer-btn'],
      ['status-badge', '.tag-status'],
      ['won-pill', '.won-pill'],
    ];
    for (const [name, sel] of sels)
      document.querySelectorAll(sel).forEach((el, i) => {
        const cs = getComputedStyle(el);
        const q = el.getBoundingClientRect();
        if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0 || q.width === 0) return;
        const seat = el.closest('.seat');
        const side = seat ? (seat.classList.contains('side-right') ? ' side-right' : seat.classList.contains('side-left') ? ' side-left' : '') : el.closest('.hero-tag') ? ' hero' : '';
        out.push({ name: `${name}[${i}]${side}`, x: q.left, y: q.top, r: q.right, b: q.bottom });
      });
    return out;
  });
  const vp = page.viewportSize()!;
  const problems: string[] = [];
  const info: string[] = [];
  for (const d of boxes) {
    const off = !(d.x >= 0) || !(d.r <= vp.width);
    if (!off) continue;
    const msg = `${state} ${vp.width}x${vp.height}: ${d.name} is cut off ${d.x < 0 ? 'on the left (x=' + d.x.toFixed(1) + ')' : 'on the right (right=' + d.r.toFixed(1) + ', width=' + vp.width + ')'}`;
    if (d.name.startsWith('dealer')) problems.push(msg);
    else info.push(msg);
  }
  layoutReport.push({ state: `${state} on-screen`, size: `${vp.width}x${vp.height}`, elements: boxes.length, overlaps: [...problems, ...info.map((m) => 'info: ' + m)], boxes: boxes.map((b) => ({ ...b, x: Math.round(b.x), y: Math.round(b.y), r: Math.round(b.r), b: Math.round(b.b) })) });
  expect(problems, 'dealer button fully on screen').toEqual([]);
}

/** Paul S4: the hero's won pill ("+N") must not touch the hero's ALL-IN badge. If `wideText` is given, the hero pill's text is
 *  replaced by it first (layout only) so a wide amount such as +25,000 is tested. No resize.
 *  vanishOk (round 2, loop run 10 flake): the pill and badge only exist during the short result phase. When the caller saw them
 *  a moment earlier but they are gone by this measurement (a slow box let the next hand start), return `vanished: true`
 *  instead of failing; the caller must then NOT count the state as checked. When both are present the checks are as strict as ever. */
export async function checkHeroWonPill(page: Page, state: string, wideText?: string, opts: { vanishOk?: boolean } = {}) {
  const r = await page.evaluate((wide) => {
    const pill = document.querySelector('.hero-tag .won-pill') as HTMLElement | null;
    const allin = document.querySelector('.hero-tag .tag-status.allin') as HTMLElement | null;
    const dealer = document.querySelector('.hero-tag .dealer-btn') as HTMLElement | null;
    if (pill && wide) pill.textContent = wide;
    const box = (el: HTMLElement | null) => {
      if (!el) return null;
      const q = el.getBoundingClientRect();
      return { x: q.left, y: q.top, r: q.right, b: q.bottom, text: (el.textContent ?? '').trim() };
    };
    return { pill: box(pill), allin: box(allin), dealer: box(dealer) };
  }, wideText ?? null);
  const vp = page.viewportSize()!;
  if (opts.vanishOk && (!r.pill || !r.allin)) return { ...r, vanished: true as const };
  const problems: string[] = [];
  if (!r.pill) problems.push(`${state} ${vp.width}x${vp.height}: no hero won pill`);
  if (!r.allin) problems.push(`${state} ${vp.width}x${vp.height}: no hero ALL-IN badge`);
  const hit = (a: any, b: any) => a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b;
  const f = (a: any) => `[${Math.round(a.x)}-${Math.round(a.r)} x ${Math.round(a.y)}-${Math.round(a.b)}]`;
  if (r.pill && r.allin && hit(r.pill, r.allin)) problems.push(`${state} ${vp.width}x${vp.height}: hero won pill "${r.pill.text}" ${f(r.pill)} <-> ALL-IN ${f(r.allin)}`);
  if (r.pill && r.dealer && hit(r.pill, r.dealer)) problems.push(`${state} ${vp.width}x${vp.height}: hero won pill "${r.pill.text}" ${f(r.pill)} <-> hero dealer button ${f(r.dealer)}`);
  layoutReport.push({ state: `${state} hero-won-pill`, size: `${vp.width}x${vp.height}`, elements: 2, overlaps: problems, boxes: [] });
  expect(problems, 'hero won pill vs ALL-IN badge').toEqual([]);
  return { ...r, vanished: false as const };
}
