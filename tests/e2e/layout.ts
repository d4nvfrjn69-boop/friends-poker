// Automated layout check: on the table screen, no two of these elements' bounding boxes may intersect
// (seat tags incl. dealer button / odds pill, bet pills, pot pill, opponent card backs vs the upper 70% of the opponent avatar, board cards + slots, hole cards, action buttons, emote button).
import { expect, type Page } from '@playwright/test';
import { printedRankPx, type RankSample } from '../card-rank.ts';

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
        // #36: a card is measured by its visible, moving face (.card-lift), not the outer slot; a hole-card row by the union of its faces
        let r = el.getBoundingClientRect();
        const lift = el.matches('.card') ? el.querySelector(':scope > .card-lift') : null;
        if (lift) r = lift.getBoundingClientRect();
        if ((name === 'opp-hole-cards' || name === 'my-hole-cards') && el.querySelector(':scope > .card > .card-lift')) {
          const fs = [...el.querySelectorAll(':scope > .card > .card-lift')].map((f) => f.getBoundingClientRect());
          r = { left: Math.min(...fs.map((f) => f.left)), top: Math.min(...fs.map((f) => f.top)), right: Math.max(...fs.map((f) => f.right)), bottom: Math.max(...fs.map((f) => f.bottom)) } as DOMRect;
        }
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
/** Printed rank height of every visible face-up card. App-drawn cards: computed font-size of the rank span .cr.
 *  Image cards (class img whose <img> is displayed): rendered card height x the art's rank-glyph ratio (tests/card-rank.ts).
 *  A card with image art that shows its drawn face instead (compact phone seat cards) is measured as a drawn card. */
async function cardRanks(page: Page): Promise<CardRank[]> {
  const samples: RankSample[] = await page.evaluate(() =>
    [...document.querySelectorAll('.card.face')]
      .filter((el) => {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) !== 0 && r.width > 0;
      })
      .map((el) => {
        const img = el.querySelector(':scope > img');
        const image = el.classList.contains('img') && !!img && getComputedStyle(img).display !== 'none';
        const rank = el.querySelector('.cr');
        return {
          card: el.getAttribute('data-card') ?? '?',
          image,
          cardHeight: ((el.querySelector(':scope > .card-lift > img') as HTMLElement | null) ?? (el as HTMLElement)).getBoundingClientRect().height,
          rankFontPx: rank ? parseFloat(getComputedStyle(rank).fontSize) : 0,
        };
      }),
  );
  return samples.map((s) => ({ card: s.card, fontPx: printedRankPx(s) }));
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
        let q = el.getBoundingClientRect();
        const rowFaces = el.matches('.seat-cards') ? [...el.querySelectorAll(':scope > .card > .card-lift')].map((f) => f.getBoundingClientRect()) : []; // #36 visible faces
        if (rowFaces.length) q = { left: Math.min(...rowFaces.map((f) => f.left)), top: Math.min(...rowFaces.map((f) => f.top)), right: Math.max(...rowFaces.map((f) => f.right)), bottom: Math.max(...rowFaces.map((f) => f.bottom)) } as DOMRect;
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

// ---------------------------------------------------------------------------------------------------------------------------------
// Crowded-table check (DPSE-37). STRICT: no pixel slack, any shared area is a problem. Measured at the page's CURRENT viewport and
// resting animations (no resize). Elements: name tags, their badges (dealer D = circle, odds, ALL-IN / status, won pill), bet pills
// (also the chip-slide ghosts at their start), the pot pill, board cards and slots, opponent hole cards, opponent portraits (circles),
// opponent won pills, your hole cards and portrait, the action buttons. The win-flash ring is part of a winner's tag / card (6 px
// around it). Two elements of the SAME seat may touch (a tag with its own D, a portrait with its own cards). Every element must also be
// fully on screen and not under the top bar.
// ---------------------------------------------------------------------------------------------------------------------------------
type CBox = { name: string; kind: string; seat: string; x: number; y: number; r: number; b: number; circle?: boolean };

async function collectCrowded(page: Page): Promise<CBox[]> {
  return page.evaluate(() => {
    const out: CBox[] = [];
    const vis = (el: Element) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) !== 0 && r.width > 0 && r.height > 0;
    };
    const seatOf = (el: Element) => {
      const s = el.closest('.seat');
      if (s) return s.querySelector('[data-testid^="seat-"][data-name]')?.getAttribute('data-testid') ?? 'seat?';
      return el.closest('.hero, .hero-tag') ? 'hero' : '';
    };
    const add = (kind: string, el: Element, i: number, opt: { grow?: number; circle?: boolean; seat?: string; label?: string } = {}) => {
      const faceEl = (el.matches('.card') && el.querySelector(':scope > .card-lift')) || el; // #36: visible moving card face, not the slot
      let q = faceEl.getBoundingClientRect();
      const rowFaces = el.matches('.seat-cards, .hero-cards') ? [...el.querySelectorAll(':scope > .card > .card-lift')].map((f) => f.getBoundingClientRect()) : [];
      if (rowFaces.length) q = { left: Math.min(...rowFaces.map((f) => f.left)), top: Math.min(...rowFaces.map((f) => f.top)), right: Math.max(...rowFaces.map((f) => f.right)), bottom: Math.max(...rowFaces.map((f) => f.bottom)) } as DOMRect;
      const g = opt.grow ?? 0;
      const label = opt.label ?? (el.getAttribute('data-testid') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 24);
      out.push({ name: `${kind}[${i}]${label ? ' "' + label + '"' : ''}`, kind, seat: opt.seat ?? seatOf(el), x: q.left - g, y: q.top - g, r: q.right + g, b: q.bottom + g, circle: opt.circle });
    };
    // the win-flash ring: inset -1 px + a 2 px white + 3 px pink ring = 6 px around the winner's tag / card
    const ring = (el: Element) => (el.classList.contains('neon') ? 6 : 0);
    document.querySelectorAll('.tag').forEach((el, i) => {
      if (!vis(el) && getComputedStyle(el).display !== 'contents') return;
      const seat = seatOf(el);
      // compact phone seats: the tag itself is display: contents (no box); its visible pill is .tag-text
      const pill = getComputedStyle(el).display === 'contents' ? el.querySelector(':scope > .tag-text') : null;
      if (pill) {
        const q = pill.getBoundingClientRect();
        const g = ring(el);
        out.push({ name: `tag[${i}] "${el.getAttribute('data-testid') ?? ''}"`, kind: 'tag', seat, x: q.left - g, y: q.top - g, r: q.right + g, b: q.bottom + g });
      }
      else add('tag', el, i, { grow: ring(el), seat, label: el.getAttribute('data-testid') ?? '' });
      // name and chip count as separate boxes (Gork / Woody: the badge, the name and the chip tag must not overlap or be cramped)
      el.querySelectorAll('.tag-name, .tag-chips').forEach((c, j) => vis(c) && add(c.classList.contains('tag-name') ? 'name' : 'chips', c, i * 10 + j, { seat, label: (c.textContent ?? '').trim() }));
      el.querySelectorAll('.dealer-btn, .odds, .tag-status, .won-pill').forEach((c, j) => {
        if (!vis(c)) return;
        const k = c.classList.contains('dealer-btn') ? 'dealer' : c.classList.contains('odds') ? 'odds' : c.classList.contains('won-pill') ? 'won' : 'status';
        add(k, c, i * 10 + j, { seat, circle: k === 'dealer', label: el.getAttribute('data-testid') ?? '' });
      });
    });
    document.querySelectorAll('.bet').forEach((el, i) => vis(el) && add('bet', el, i, { seat: '', label: el.getAttribute('data-testid') ?? 'ghost' }));
    document.querySelectorAll('.pill.pot').forEach((el, i) => vis(el) && add('pot', el, i, { seat: '' }));
    // Sit & Go status bar (level, players left, blinds, the 'Game ends in m:ss' countdown): nothing may sit under it
    document.querySelectorAll('.sng-bar').forEach((el, i) => vis(el) && add('sng-bar', el, i, { seat: '' }));
    document.querySelectorAll('.board > .card').forEach((el, i) => vis(el) && add('board', el, i, { grow: ring(el), seat: '' }));
    document.querySelectorAll('.seat-cards').forEach((el, i) => {
      if (!el.children.length || !vis(el)) return;
      add('opp-cards', el, i);
      Array.from(el.children).forEach((c, j) => ring(c) && add('opp-card-ring', c, i * 10 + j, { grow: ring(c), seat: seatOf(el) }));
    });
    document.querySelectorAll('.seat .bust').forEach((el, i) => vis(el) && add('opp-avatar', el, i, { circle: true }));
    document.querySelectorAll('.seat > .seat-won').forEach((el, i) => vis(el) && add('opp-won', el, i));
    document.querySelectorAll('.hero-cards').forEach((el, i) => {
      if (!el.children.length || !vis(el)) return;
      add('my-cards', el, i, { seat: 'hero' });
      Array.from(el.children).forEach((c, j) => ring(c) && add('my-card-ring', c, i * 10 + j, { grow: ring(c), seat: 'hero' }));
    });
    document.querySelectorAll('.hero-back').forEach((el, i) => vis(el) && add('my-portrait', el, i, { seat: 'hero' }));
    document.querySelectorAll('.bottom button:not([data-testid="emote-toggle"]):not([data-testid="qc-toggle"])').forEach((el, i) => vis(el) && add('action', el, i, { seat: '' }));
    ['emote-toggle', 'qc-toggle'].forEach((id) => document.querySelectorAll(`[data-testid="${id}"]`).forEach((el, i) => vis(el) && add('chat-button', el, i, { seat: '' })));
    return out;
  });
}

function hitCrowded(a: CBox, b: CBox) {
  const circ = (c: CBox, o: CBox) => {
    const cx = (c.x + c.r) / 2, cy = (c.y + c.b) / 2, rad = Math.min(c.r - c.x, c.b - c.y) / 2;
    if (o.circle) {
      const ox = (o.x + o.r) / 2, oy = (o.y + o.b) / 2, orad = Math.min(o.r - o.x, o.b - o.y) / 2;
      return Math.hypot(cx - ox, cy - oy) < rad + orad;
    }
    const nx = Math.max(o.x, Math.min(cx, o.r)), ny = Math.max(o.y, Math.min(cy, o.b));
    return Math.hypot(cx - nx, cy - ny) < rad;
  };
  if (a.circle) return circ(a, b);
  if (b.circle) return circ(b, a);
  return a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b;
}

/** Inside one seat, the status badge (ALL-IN, folded...) must not cover the avatar or the name / chip tag (Gork / Woody review of pack 0037). */
function sameSeatClash(a: CBox, b: CBox) {
  const pair = (x: string, y: string) => (a.kind === x && b.kind === y) || (a.kind === y && b.kind === x);
  if (a.seat === 'hero' || b.seat === 'hero') return false; // your own tag: the ALL-IN badge sits on its corner by design
  // the tag-text pill and the name / chips inside it are the same tag: skip that pair
  if (pair('tag', 'name') || pair('tag', 'chips')) return false;
  return pair('status', 'opp-avatar') || pair('status', 'tag') || pair('status', 'name') || pair('status', 'chips');
}

/** Strict crowded-table check at the CURRENT viewport. Returns the list of problems (and records them in layoutReport). */
export async function crowdedProblems(page: Page, state: string): Promise<string[]> {
  await waitForFiniteAnimations(page);
  const boxes = await collectCrowded(page);
  const vp = page.viewportSize()!;
  const compactScreen = await page.evaluate(() => !!document.querySelector('.table-screen.compact'));
  const top = await page.evaluate(() => document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0);
  const bottom = await page.evaluate(() => Math.min(...[...document.querySelectorAll('.bottom button')].map((e) => e.getBoundingClientRect().top).concat([1e9])));
  const tag = `${state} ${vp.width}x${vp.height}`;
  const problems: string[] = [];
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.seat && a.seat === b.seat && !(compactScreen && sameSeatClash(a, b))) continue; // parts of one seat may touch, except the status badge on its own avatar / name / chips
      if (a.kind === 'board' && b.kind === 'board') continue;
      if (a.kind === 'action' && b.kind === 'action') continue;
      // your portrait is only judged against the bet pills, the pot, the board and the opponents' portraits / tags (your own cards and tag sit on it by design)
      if ((a.kind === 'my-portrait') !== (b.kind === 'my-portrait')) {
        const o = a.kind === 'my-portrait' ? b : a;
        if (!['bet', 'pot', 'board', 'opp-avatar', 'tag', 'opp-cards'].includes(o.kind) || (o.kind === 'tag' && o.seat === 'hero')) continue;
      }
      if (a.kind === 'my-portrait' && b.kind === 'my-portrait') continue;
      if (hitCrowded(a, b)) problems.push(`${tag}: ${a.name} <-> ${b.name}`);
    }
  for (const a of boxes) {
    if (a.kind === 'my-portrait') continue;
    if (a.x < 0 || a.r > vp.width || a.b > vp.height) problems.push(`${tag}: ${a.name} is off screen`);
    else if (a.kind !== 'action' && a.kind !== 'chat-button' && a.y < top) problems.push(`${tag}: ${a.name} is under the top bar`);
    else if (['bet', 'tag', 'opp-avatar', 'opp-cards', 'dealer', 'status', 'odds', 'won', 'opp-won', 'name', 'chips'].includes(a.kind) && a.b > bottom) problems.push(`${tag}: ${a.name} is under the action bar`);
  }
  problems.push(...(await ownershipProblems(page, state)));
  problems.push(...(await seatPartOwnershipProblems(page, state)));
  layoutReport.push({ state: `${state} crowded`, size: `${vp.width}x${vp.height}`, elements: boxes.length, overlaps: problems, boxes: boxes.map((b) => ({ name: b.name, x: Math.round(b.x), y: Math.round(b.y), r: Math.round(b.r), b: Math.round(b.b) })) });
  return problems;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Bet-pill ownership (DPSE-37 follow-up). A bet pill (or a chip-slide ghost at its start) must belong, visibly, to its own seat:
//  (1) every layout: of all the seats on the table (opponents' seat boxes and the hero's cards + tag), the one whose centre is nearest to
//      the pill's centre must be the pill's own seat;
//  (2) phone compact layout, column seats: the pill's vertical centre is inside its own seat box's vertical span, and the pill is on the
//      inner side of that seat (left column: pill to the right of the seat; right column: pill to the left).
// No slack. The hero's pill is not a column seat.
// ---------------------------------------------------------------------------------------------------------------------------------
type OSeat = { id: string; x: number; y: number; r: number; b: number; col: '' | 'left' | 'right' };
type OPill = { id: string; x: number; y: number; r: number; b: number };

async function collectOwnership(page: Page): Promise<{ seats: OSeat[]; pills: OPill[]; compact: boolean }> {
  return page.evaluate(() => {
    const vis = (el: Element) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) !== 0 && r.width > 0 && r.height > 0;
    };
    const seats: OSeat[] = [];
    const idOf = (el: Element) => el.querySelector('[data-testid^="seat-"][data-name]')?.getAttribute('data-testid') ?? '';
    document.querySelectorAll('.seat:not(.empty)').forEach((s) => {
      if (!vis(s)) return;
      const q = s.getBoundingClientRect();
      const col = s.classList.contains('compact') ? (s.classList.contains('side-left') ? 'left' : s.classList.contains('side-right') ? 'right' : '') : '';
      seats.push({ id: idOf(s), x: q.left, y: q.top, r: q.right, b: q.bottom, col });
    });
    const heroTag = document.querySelector('.hero-tag .tag');
    if (heroTag && vis(heroTag)) {
      const q = heroTag.getBoundingClientRect();
      let x = q.left, y = q.top, r = q.right, b = q.bottom;
      const cards = document.querySelector('.hero-cards');
      if (cards && cards.children.length && vis(cards)) {
        const c = cards.getBoundingClientRect();
        x = Math.min(x, c.left); y = Math.min(y, c.top); r = Math.max(r, c.right); b = Math.max(b, c.bottom);
      }
      seats.push({ id: heroTag.getAttribute('data-testid') ?? '', x, y, r, b, col: '' });
    }
    const pills: OPill[] = [];
    document.querySelectorAll('.bet').forEach((p) => {
      if (!vis(p)) return;
      const t = p.getAttribute('data-testid') ?? '';
      const m = /^bet-(?:ghost-)?(\d+)/.exec(t);
      if (!m) return;
      const q = p.getBoundingClientRect();
      pills.push({ id: m[1], x: q.left, y: q.top, r: q.right, b: q.bottom });
    });
    return { seats, pills, compact: !!document.querySelector('.table-screen.compact') };
  });
}

/** Parts of a seat (status badge ALL-IN / folded, name, chip count, and on phone the D and avatar) must sit in / next to their own seat:
 *  each part's centre must be inside its own seat box (4 px tolerance) and nearer to its own seat's centre than to any other seat's.
 *  On the compact phone layout the seat box is the grid of portrait, cards, name and badge rows, so a badge pushed out of its seat is caught.
 *  Gork / Woody review of pack 0037. */
export async function seatPartOwnershipProblems(page: Page, state: string): Promise<string[]> {
  const data = await page.evaluate(() => {
    const vis = (el: Element) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) !== 0 && r.width > 0 && r.height > 0;
    };
    const box = (el: Element) => { const q = el.getBoundingClientRect(); return { x: q.left, y: q.top, r: q.right, b: q.bottom }; };
    const seats: { id: string; x: number; y: number; r: number; b: number; parts: { kind: string; x: number; y: number; r: number; b: number }[] }[] = [];
    document.querySelectorAll('.seat:not(.empty)').forEach((s) => {
      if (!vis(s) || !s.querySelector('.bust')) return;
      const id = s.querySelector('[data-testid^="seat-"][data-name]')?.getAttribute('data-testid') ?? '';
      const parts: { kind: string; x: number; y: number; r: number; b: number }[] = [];
      const kinds: [string, string][] = [['.tag-status', 'status badge'], ['.tag-name', 'name'], ['.tag-chips', 'chip tag'], ['.dealer-btn', 'D'], ['.bust', 'avatar']];
      for (const [sel, kind] of kinds) s.querySelectorAll(sel).forEach((e) => vis(e) && parts.push({ kind, ...box(e) }));
      seats.push({ id, ...box(s), parts });
    });
    return seats;
  });
  const vp = page.viewportSize()!;
  const tag = `${state} ${vp.width}x${vp.height}`;
  const cx = (b: { x: number; r: number }) => (b.x + b.r) / 2, cy = (b: { y: number; b: number }) => (b.y + b.b) / 2;
  const problems: string[] = [];
  for (const own of data)
    for (const p of own.parts) {
      // (the iPad badge sits beside its seat by design, so "inside the seat box" is not required; being nearest to its own seat is)
      let best = own, bestD = Infinity;
      for (const s of data) {
        const d = Math.hypot(cx(s) - cx(p), cy(s) - cy(p));
        if (d < bestD) { bestD = d; best = s; }
      }
      if (best !== own) problems.push(`${tag}: ${p.kind} of ${own.id} is nearest to ${best.id} (${bestD.toFixed(0)} px), not to its own seat`);
    }
  return problems;
}

export async function ownershipProblems(page: Page, state: string): Promise<string[]> {
  const { seats, pills } = await collectOwnership(page);
  const vp = page.viewportSize()!;
  const tag = `${state} ${vp.width}x${vp.height}`;
  const problems: string[] = [];
  const cx = (b: { x: number; r: number }) => (b.x + b.r) / 2, cy = (b: { y: number; b: number }) => (b.y + b.b) / 2;
  for (const p of pills) {
    const own = seats.find((s) => s.id === `seat-${p.id}`);
    if (!own) { problems.push(`${tag}: bet pill of seat ${p.id} has no seat box`); continue; }
    let best: OSeat | null = null, bestD = Infinity;
    for (const s of seats) {
      const d = Math.hypot(cx(s) - cx(p), cy(s) - cy(p));
      if (d < bestD) { bestD = d; best = s; }
    }
    if (best && best.id !== own.id) problems.push(`${tag}: bet pill of seat ${p.id} is nearest to ${best.id} (${bestD.toFixed(0)} px), not to its own seat`);
    if (own.col) {
      if (!(cy(p) >= own.y && cy(p) <= own.b)) problems.push(`${tag}: bet pill of seat ${p.id} (centre y ${cy(p).toFixed(0)}) is not in its seat's row (seat y ${own.y.toFixed(0)}-${own.b.toFixed(0)})`);
      const inner = own.col === 'left' ? p.x >= own.r : p.r <= own.x;
      if (!inner) problems.push(`${tag}: bet pill of seat ${p.id} is not on the inner side of its ${own.col}-column seat`);
    }
  }
  return problems;
}

/** Status badges (ALL-IN, Folded, ...) inside their own seat's name tag: the badge must not touch the name tag box (gap >= 2 px on the
 *  side it sits on) and the badge text must have a WCAG contrast of at least 4.5:1 against the badge background.
 *  Paul r1 on pack 0532, non-blocking 7: iPad 1194x834, 9 all-in seats, the ALL-IN pill sat on the top edge of the name pill, white on pink 3.2:1. */
export const STATUS_BADGE_MIN_GAP = 2;
export const STATUS_BADGE_MIN_CONTRAST = 4.5;
export async function statusBadgeProblems(page: Page, state: string): Promise<string[]> {
  const vp = page.viewportSize()!;
  const tag = `${state} ${vp.width}x${vp.height}`;
  const rows = await page.evaluate(() => {
  /** True when the element paints something visible of its own (a background, a border, an image, a shadow or text). */
/** An <img> paints only where its pixels are opaque: the hero figure's box reaches past the figure into transparent margins
 *  (e.g. the left margin of player_back.webp over the lower-left seat's badge on iPad landscape). Sample the image's alpha at the point,
 *  mapping through object-fit. If the pixels cannot be read (not loaded, tainted canvas), keep the box verdict (fail closed). */
const alphaCache = new Map<HTMLImageElement, { w: number; h: number; d: Uint8ClampedArray } | null>();
function imagePaintsAt(e: Element, x: number, y: number) {
  if (!(e instanceof HTMLImageElement)) return true;
  if (!e.complete || !e.naturalWidth) return true;
  let c = alphaCache.get(e);
  if (c === undefined) {
    try {
      const cv = document.createElement('canvas');
      cv.width = e.naturalWidth; cv.height = e.naturalHeight;
      const g = cv.getContext('2d')!;
      g.drawImage(e, 0, 0);
      c = { w: cv.width, h: cv.height, d: g.getImageData(0, 0, cv.width, cv.height).data };
    } catch { c = null; }
    alphaCache.set(e, c);
  }
  if (!c) return true;
  const q = e.getBoundingClientRect();
  const cs = getComputedStyle(e);
  let sx = q.width / c.w, sy = q.height / c.h, ox = 0, oy = 0;
  if (cs.objectFit === 'contain' || cs.objectFit === 'cover' || cs.objectFit === 'none' || cs.objectFit === 'scale-down') {
    let k = cs.objectFit === 'cover' ? Math.max(sx, sy) : cs.objectFit === 'none' ? 1 : Math.min(sx, sy);
    if (cs.objectFit === 'scale-down') k = Math.min(1, k);
    sx = sy = k;
    const pos = cs.objectPosition.split(' ');
    const frac = (v: string | undefined) => (v && v.endsWith('%') ? parseFloat(v) / 100 : 0.5);
    ox = (q.width - c.w * k) * frac(pos[0]); oy = (q.height - c.h * k) * frac(pos[1] ?? pos[0]);
  }
  const ix = Math.floor((x - q.left - ox) / sx), iy = Math.floor((y - q.top - oy) / sy);
  if (ix < 0 || iy < 0 || ix >= c.w || iy >= c.h) return false;
  return c.d[(iy * c.w + ix) * 4 + 3] > 12;
}
function paintsSomething(e: Element) {
  const cs = getComputedStyle(e);
  if (cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
  const bg = cs.backgroundColor.match(/[\d.]+/g) ?? [];
  if (bg.length >= 3 && (bg.length < 4 || Number(bg[3]) > 0.05)) return true;
  if (cs.backgroundImage !== 'none') return true;
  if (e.tagName === 'IMG' || e.tagName === 'CANVAS' || e.tagName === 'svg') return true;
  if (['borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'].some((k) => parseFloat((cs as any)[k]) > 0 && cs.borderTopStyle !== 'none')) return true;
  return false;
}
    const parse = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = (c: number[]) => {
      const f = (x: number) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const out: { seat: string; text: string; gap: number; side: string; contrast: number; fg: string; bg: string; covered: number; samples: number }[] = [];
    document.querySelectorAll('.seat > .tag > .tag-status, .hero-tag > .tag > .tag-status').forEach((b) => {
      const cs = getComputedStyle(b);
      const r = b.getBoundingClientRect();
      if (cs.visibility === 'hidden' || cs.display === 'none' || r.width === 0) return;
      const t = b.closest('.tag')!.getBoundingClientRect();
      // gap on the side where the badge sits outside the tag box; negative = overlaps the tag
      let gap = -Math.max(0, Math.min(b2(r.bottom, t.bottom) - Math.max(r.top, t.top), b2(r.right, t.right) - Math.max(r.left, t.left)));
      let side = 'overlapping';
      if (r.bottom <= t.top + 0.5) { gap = t.top - r.bottom; side = 'above'; }
      else if (r.top >= t.bottom - 0.5) { gap = r.top - t.bottom; side = 'below'; }
      else if (r.left >= t.right - 0.5) { gap = r.left - t.right; side = 'right'; }
      else if (r.right <= t.left + 0.5) { gap = t.left - r.right; side = 'left'; }
      function b2(a: number, c: number) { return Math.min(a, c); }
      const fg = parse(cs.color), bg = parse(cs.backgroundColor);
      // a translucent background is blended over the tag's own background
      const alpha = bg.length > 3 ? bg[3] : 1;
      const tagBg = parse(getComputedStyle(b.closest('.tag')!).backgroundColor);
      const eff = [0, 1, 2].map((i) => bg[i] * alpha + (tagBg[i] ?? 30) * (1 - alpha));
      const l1 = lum(fg), l2 = lum(eff);
      const contrast = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      // covered? sample the badge on a grid; a point whose top element is not the badge (or inside it) is covered by something else
      let covered = 0, samples = 0;
      for (const fx of [0.1, 0.3, 0.5, 0.7, 0.9]) for (const fy of [0.25, 0.5, 0.75]) {
        samples++;
        // elementsFromPoint lists every element at the point in paint order, also pointer-events: none ones (the badge is one)
        // WebKit leaves pointer-events: none elements (the hero and its badge) out of elementsFromPoint: switch hit testing on for the check, then restore
        document.querySelectorAll<HTMLElement>('*').forEach((e) => { if (getComputedStyle(e).pointerEvents === 'none' && !(e as any).__peSaved) { (e as any).__peSaved = e.style.pointerEvents || 'unset'; e.style.setProperty('pointer-events', 'auto', 'important'); } });
        const stack = document.elementsFromPoint(r.left + r.width * fx, r.top + r.height * fy);
        const ib = stack.findIndex((e) => e === b || b.contains(e));
        const px = r.left + r.width * fx, py = r.top + r.height * fy;
        const covering = stack.slice(0, ib < 0 ? stack.length : ib).filter((e) => !e.contains(b) && paintsSomething(e) && imagePaintsAt(e, px, py));
        if (ib < 0 || covering.length) covered++;
      }
      out.push({ seat: (b.closest('.tag') as HTMLElement).dataset.name ?? '?', text: (b.textContent ?? '').trim(), gap, side, contrast, fg: cs.color, bg: cs.backgroundColor, covered, samples });
    });
    return out;
  });
  await page.evaluate(() => { document.querySelectorAll<HTMLElement>('*').forEach((e) => { const v = (e as any).__peSaved; if (v) { if (v === 'unset') e.style.removeProperty('pointer-events'); else e.style.pointerEvents = v; delete (e as any).__peSaved; } }); });
  const problems: string[] = [];
  for (const r of rows) {
    if (r.gap < STATUS_BADGE_MIN_GAP - 1e-6) problems.push(`${tag}: status badge "${r.text}" of ${r.seat} ${r.side === 'overlapping' ? 'overlaps' : 'touches'} its name tag (gap ${r.gap.toFixed(1)} px, need >= ${STATUS_BADGE_MIN_GAP} px)`);
    if (r.covered > 0) problems.push(`${tag}: status badge "${r.text}" of ${r.seat} is covered at ${r.covered} of ${r.samples} sample points`);
    if (r.contrast < STATUS_BADGE_MIN_CONTRAST - 1e-6) problems.push(`${tag}: status badge "${r.text}" of ${r.seat} text contrast ${r.contrast.toFixed(2)}:1 (${r.fg} on ${r.bg}), need >= ${STATUS_BADGE_MIN_CONTRAST}:1`);
  }
  return problems;
}

/** Gork's review of the polish 0920 shots (Dec 10): ENFORCED clearance rules, measured on the PAINTED boxes (the neon win ring of a tag or
 *  card reaches 6 px past its box: ::after inset -1 px + 5 px spread; the gold best-cards ring of .card.hi reaches 3 px):
 *  (the ring sizes are read from the computed styles, see ring() below)
 *  1) FACE: no card (hole, revealed, board) covers any face: the face/head area of a portrait is its box minus 20% on each side, from the top
 *     down to FACE_BOTTOM of its height (the art is bottom-aligned, so the chin of the lowest-drawn face sits above that line).
 *  2) BADGE: a status badge (ALL-IN etc.) never overlaps any name tag and keeps TAG_CLEAR px from it (its own tag too).
 *  3) CARD-TAG: a card keeps TAG_CLEAR px from every name tag.
 *  Runs on ONE page at its current viewport. Returns the problems (the caller asserts). */
export const FACE_BOTTOM = 0.85;
export const TAG_CLEAR = 3;
export async function tagClearanceProblems(page: Page, state: string): Promise<string[]> {
  await waitForFiniteAnimations(page);
  const vp = page.viewportSize()!;
  const tag = `${state} ${vp.width}x${vp.height}`;
  const d = await page.evaluate(([faceBottom]) => {
    const vis = (el: Element) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) !== 0 && r.width > 0 && r.height > 0 && !el.closest('.bet-ghost');
    };
    const who = (el: Element) => {
      const seat = el.closest('.seat');
      if (seat) return (seat.querySelector('.tag') as HTMLElement | null)?.dataset.name ?? 'seat';
      if (el.closest('.hero-tag, .hero-cards, .hero')) return 'hero';
      if (el.closest('.board')) return 'board';
      return '?';
    };
    // how far a ring paints past the box: the solid (unblurred) spread of the element's own box-shadow and of its ::after ring (plus the
    // ::after's negative inset). Blurred glows are not counted. E.g. the neon ring: inset -1 px + 5 px spread = 6 px; .card.hi: 3 px.
    const spread = (sh: string) => Math.max(0, ...(sh === 'none' ? [] : sh.split(/,(?![^(]*\))/).filter((x) => !/inset/.test(x)).map((x) => {
      const n = (x.replace(/rgba?\([^)]*\)|#[0-9a-f]+|[a-z]+\b(?!\()/gi, ' ').match(/-?[\d.]+(?=px)|\b0\b/g) ?? []).map(Number);
      return n.length >= 4 && n[2] === 0 ? n[3] : 0; // offset-x offset-y blur spread: only an unblurred spread is a solid ring
    })));
    const ring = (el: Element) => {
      const lift = el.matches('.card') ? el.querySelector(':scope > .card-lift') : null; // #36: rings painted on the visible face
      const own = Math.max(spread(getComputedStyle(el).boxShadow), lift ? spread(getComputedStyle(lift).boxShadow) : 0);
      const a = getComputedStyle(el, '::after');
      const after = a.content && a.content !== 'none' && a.position === 'absolute' ? spread(a.boxShadow) + Math.max(0, -parseFloat(a.top) || 0) : 0;
      return Math.max(own, after);
    };
    const box = (el: Element, grow = 0) => { const r = ((el.matches('.card') && el.querySelector(':scope > .card-lift')) || el).getBoundingClientRect(); return { x: r.left - grow, y: r.top - grow, r: r.right + grow, b: r.bottom + grow }; };
    const faces = [...document.querySelectorAll('.seat .bust')].filter(vis).map((el) => {
      const r = el.getBoundingClientRect();
      return { who: who(el), x: r.left + r.width * 0.2, r: r.right - r.width * 0.2, y: r.top, b: r.top + r.height * (faceBottom as number) };
    });
    const cards = [...document.querySelectorAll('.card')].filter((el) => vis(el) && !el.classList.contains('slot')).map((el) => ({ who: who(el), text: el.getAttribute('data-card') ?? 'back', ...box(el, ring(el)) }));
    const tags = [...document.querySelectorAll('.seat > .tag, .hero-tag > .tag')].filter(vis).map((el) => ({ who: who(el), ...box(el, ring(el)) }));
    const badges = [...document.querySelectorAll('.tag-status')].filter(vis).map((el) => ({ who: who(el), text: (el.textContent ?? '').trim(), ...box(el) }));
    return { faces, cards, tags, badges };
  }, [FACE_BOTTOM]);
  const hit = (a: { x: number; y: number; r: number; b: number }, b: { x: number; y: number; r: number; b: number }, gap = 0) => a.x < b.r + gap && b.x < a.r + gap && a.y < b.b + gap && b.y < a.b + gap;
  const gapOf = (a: { x: number; y: number; r: number; b: number }, b: { x: number; y: number; r: number; b: number }) => Math.max(b.x - a.r, a.x - b.r, b.y - a.b, a.y - b.b);
  const problems: string[] = [];
  for (const f of d.faces) for (const c of d.cards) if (hit(c, f)) problems.push(`${tag}: card ${c.text || '?'} of ${c.who} covers the face of ${f.who} (card painted top ${Math.round(c.y)}, face area ends ${Math.round(f.b)})`);
  for (const b of d.badges) for (const t of d.tags) if (hit(b, t, TAG_CLEAR)) problems.push(`${tag}: badge "${b.text}" of ${b.who} ${hit(b, t) ? 'overlaps' : 'is closer than ' + TAG_CLEAR + ' px to'} the name tag of ${t.who} (gap ${gapOf(b, t).toFixed(1)} px)`);
  for (const c of d.cards) for (const t of d.tags) if (hit(c, t, TAG_CLEAR)) problems.push(`${tag}: card ${c.text || '?'} of ${c.who} ${hit(c, t) ? 'overlaps' : 'is closer than ' + TAG_CLEAR + ' px to'} the name tag of ${t.who} (gap ${gapOf(c, t).toFixed(1)} px)`);
  layoutReport.push({ state: `clearance ${state}`, size: `${vp.width}x${vp.height}`, elements: d.faces.length + d.cards.length + d.tags.length + d.badges.length, overlaps: problems, boxes: [] });
  return problems;
}

/** Gork's rule (Paul r7 PASS, card-anim 27c68b4): the back-view figure measured on its OPAQUE pixels (alpha >= 40 of the drawn image).
 *  Phone: the head (top 40 % of the figure) is 0 % covered by any card, and at least 80 % of the figure is visible.
 *  iPad: the head stays 0 % covered. Fails closed: no figure, or pixels that cannot be read, is a problem. */
export async function heroHeadProblems(page: Page, state: string): Promise<string[]> {
  const r = await page.evaluate(async () => {
    let img = document.querySelector('.hero-back') as HTMLImageElement | null;
    if (!img) return { err: 'no hero figure (.hero-back)' };
    // The style art replaces the placeholder src after the style manifest loads (gate 49588299148 job 2: placeholder at
    // +5.06 s, toon-ink at +5.28 s, inside the first hero-head check). decode() can finish for the old src, and drawImage of
    // the new, not-yet-decoded image paints nothing, which read as 'no opaque pixels'. Wait until the src has stayed the
    // same across a decode and the image is complete. Still fails closed if it never loads.
    const settleEnd = Date.now() + 5000;
    for (;;) {
      img = document.querySelector('.hero-back') as HTMLImageElement | null;
      if (!img) return { err: 'no hero figure (.hero-back)' };
      const src = img.getAttribute('src');
      try { await img.decode(); } catch { return { err: 'hero figure image did not load' }; }
      if (img.getAttribute('src') === src && img.complete && img.naturalWidth > 0) break;
      if (Date.now() > settleEnd) return { err: 'hero figure image did not settle' };
      await new Promise((res) => setTimeout(res, 50));
    }
    const q = img.getBoundingClientRect(); const W = Math.round(q.width), H = Math.round(q.height);
    if (W < 2 || H < 2) return { err: 'hero figure has no size' };
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d')!;
    let px: Uint8ClampedArray;
    try { g.drawImage(img, 0, 0, W, H); px = g.getImageData(0, 0, W, H).data; } catch { return { err: 'hero figure pixels cannot be read' }; }
    const cards = [...document.querySelectorAll('.card')].filter((e) => { const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); return b.width > 0 && b.height > 0 && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05; }).map((e) => ((e.querySelector(':scope > .card-lift')) || e).getBoundingClientRect());
    let ht = 0, hcov = 0, at = 0, acov = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (px[(y * W + x) * 4 + 3] < 40) continue;
      const sx = q.left + x + .5, sy = q.top + y + .5; const head = y < 0.4 * H;
      at++; if (head) ht++;
      if (cards.some((c) => sx >= c.left && sx <= c.right && sy >= c.top && sy <= c.bottom)) { acov++; if (head) hcov++; }
    }
    if (!at || !ht) return { err: 'hero figure has no opaque pixels' };
    const phone = document.querySelector('.table-screen')?.classList.contains('portrait') ?? innerWidth < innerHeight;
    return { phone, ipad: Math.min(innerWidth, innerHeight) >= 700, headCov: (100 * hcov) / ht, figVis: 100 * (1 - acov / at) };
  });
  const out: string[] = [];
  if ('err' in r) return [`${state}: ${r.err}`];
  if (r.headCov! > 0.05) out.push(`${state}: hero head ${r.headCov!.toFixed(1)}% covered by cards (need 0)`);
  if (r.phone && r.figVis! < 80) out.push(`${state}: hero figure only ${r.figVis!.toFixed(1)}% visible (need 80)`);
  // Gork #36 (Dec 16): on the iPad (834x1194 and 1194x834) your hole cards must not cover your own figure at all.
  if (r.ipad && r.figVis! < 99.9) out.push(`${state}: iPad hero figure ${(100 - r.figVis!).toFixed(1)}% covered by cards (need 0)`);
  return out;
}

/** Gork (Dec 14, 19:17 PST): the result / win banner (.result) must not sit over any seat's avatar, name tag (name + chips),
 *  status badge or cards, nor over your own cards, tag or portrait. At 390x844 5 players the split-pot banner lay over the
 *  lower seats' avatars and their faces showed through it; at 834x1194 5 players the wide split banner lay over the lower
 *  name tags. Avatar and portrait images are judged on their OPAQUE pixels (alpha >= 40), read from the image itself and
 *  mapped through object-fit; tags, badges and cards on their boxes. Fails closed if an image's pixels cannot be read. */
export async function bannerSeatProblems(page: Page, state: string): Promise<string[]> {
  const vp = page.viewportSize()!;
  const tag = `${state} ${vp.width}x${vp.height}`;
  return page.evaluate((tag) => {
    const out: string[] = [];
    const rb = document.querySelector('.result') as HTMLElement | null;
    if (!rb) return out;
    const cs = getComputedStyle(rb);
    const r = rb.getBoundingClientRect();
    if (cs.display === 'none' || cs.visibility === 'hidden' || r.width === 0) return out;
    const B = { x: r.left, y: r.top, r: r.right, b: r.bottom };
    const text = (rb.textContent ?? '').trim().slice(0, 50);
    const vis = (el: Element) => { const c = getComputedStyle(el); const q = el.getBoundingClientRect(); return c.visibility !== 'hidden' && c.display !== 'none' && Number(c.opacity) !== 0 && q.width > 0 && q.height > 0; };
    const who = (el: Element) => { const s = el.closest('.seat'); if (s) return (s.querySelector('.tag') as HTMLElement | null)?.dataset.name ?? 'seat'; return 'you'; };
    const hit = (q: DOMRect) => q.left < B.r - 0.5 && B.x < q.right - 0.5 && q.top < B.b - 0.5 && B.y < q.bottom - 0.5;
    const boxes: [string, Element][] = [
      ...[...document.querySelectorAll('.seat:not(.empty) .tag, .hero-tag .tag')].map((el) => ['name tag', el] as [string, Element]),
      ...[...document.querySelectorAll('.tag-status')].map((el) => ['status badge', el] as [string, Element]),
      ...[...document.querySelectorAll('.seat:not(.empty) .seat-cards .card, .hero-cards .card')].map((el) => ['card ' + (el.getAttribute('data-card') ?? ''), el] as [string, Element]),
    ];
    for (const [kind, el] of boxes) if (vis(el) && hit(((el.matches('.card') && el.querySelector(':scope > .card-lift')) || el).getBoundingClientRect())) out.push(`${tag}: result banner "${text}" overlaps the ${kind} of ${who(el)}`);
    for (const el of [...document.querySelectorAll('.seat:not(.empty) .bust img, img.hero-back')] as HTMLImageElement[]) {
      if (!vis(el)) continue;
      const q = el.getBoundingClientRect();
      if (!hit(q)) continue;
      if (!el.complete || !el.naturalWidth) { out.push(`${tag}: result banner check: avatar image of ${who(el)} not loaded`); continue; }
      const cv = document.createElement('canvas'); cv.width = el.naturalWidth; cv.height = el.naturalHeight;
      const g = cv.getContext('2d')!;
      let px: Uint8ClampedArray;
      try { g.drawImage(el, 0, 0); px = g.getImageData(0, 0, cv.width, cv.height).data; } catch { out.push(`${tag}: result banner check: avatar pixels of ${who(el)} cannot be read`); continue; }
      const fit = getComputedStyle(el).objectFit;
      let kx = q.width / cv.width, ky = q.height / cv.height, ox = 0, oy = 0;
      if (fit === 'contain' || fit === 'cover' || fit === 'none' || fit === 'scale-down') {
        let k = fit === 'cover' ? Math.max(kx, ky) : fit === 'none' ? 1 : Math.min(kx, ky);
        if (fit === 'scale-down') k = Math.min(1, k);
        kx = ky = k;
        const pos = getComputedStyle(el).objectPosition.split(' ');
        const fr = (v: string | undefined) => (v && v.endsWith('%') ? parseFloat(v) / 100 : 0.5);
        ox = (q.width - cv.width * k) * fr(pos[0]); oy = (q.height - cv.height * k) * fr(pos[1] ?? pos[0]);
      }
      let opaque = 0;
      const x0 = Math.max(q.left, B.x), x1 = Math.min(q.right, B.r), y0 = Math.max(q.top, B.y), y1 = Math.min(q.bottom, B.b);
      for (let y = Math.floor(y0); y < Math.ceil(y1); y++) for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
        const ix = Math.floor((x + 0.5 - q.left - ox) / kx), iy = Math.floor((y + 0.5 - q.top - oy) / ky);
        if (ix < 0 || iy < 0 || ix >= cv.width || iy >= cv.height) continue;
        if (px[(iy * cv.width + ix) * 4 + 3] >= 40) opaque++;
      }
      if (opaque > 0) out.push(`${tag}: result banner "${text}" covers the avatar of ${who(el)} (${opaque} opaque avatar pixels under the banner)`);
    }
    return out;
  }, tag);
}

// Gork checklist 2011 item 1: pot label vs seat avatars/portraits, hero name tag and dealer button vs hero cards,
// truncated/clipped text (incl. Style Shop tabs), and every stack label saying "chips".
/** Motion #36: the deal / flip / shine / fold / pot-slide motion is checked frame by frame in motion-frames.spec.ts. The layout checks
 *  measure the cards where they rest, so they first wait until no card motion runs. Fails closed: motion still running after 6 s is a problem. */
export async function motionSettled(page: Page, tag: string): Promise<string[]> {
  const ok = await page.waitForFunction(() => !document.querySelector('.card[data-anim], .card-trail, .fold-particle, .fold-ghost, .fold-slide, .pot-chip, .card-shine, .card-ghost-back'), null, { timeout: 6000 }).then(() => true, () => false);
  return ok ? [] : [tag + ': card motion still running after 6 s'];
}

export async function checklistProblems(page: Page, tag: string): Promise<string[]> {
  const unsettled = await motionSettled(page, tag);
  if (unsettled.length) return unsettled;
  return page.evaluate((tag) => {
    const out: string[] = [];
    const vis = (e: Element) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05; };
    const R = (e: Element) => e.getBoundingClientRect();
    const RF = (e: Element) => ((e.matches('.card') && e.querySelector(':scope > .card-lift')) || e).getBoundingClientRect(); // #36 visible face
    const inter = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    const name = (e: Element) => (e.closest('[data-name]') as HTMLElement | null)?.dataset.name ?? (e as HTMLElement).className;
    // pot label vs seats (the portrait/bust and the seat's own tag)
    for (const pot of [...document.querySelectorAll('.pot')].filter(vis)) {
      for (const s of [...document.querySelectorAll('.seat:not(.empty) .bust, .seat:not(.empty) > .tag')].filter(vis)) {
        if (inter(R(pot), R(s))) out.push(`${tag}: pot label "${pot.textContent?.trim()}" overlaps ${s.classList.contains('bust') ? 'avatar' : 'name tag'} of ${name(s)}`);
      }
    }
    // hero name tag and dealer button vs hero cards
    const heroCards = [...document.querySelectorAll('.hero-cards .card, .hero .card')].filter(vis);
    const heroTag = document.querySelector('.hero .tag');
    if (heroTag && vis(heroTag)) for (const c of heroCards) if (inter(R(heroTag), RF(c))) { out.push(`${tag}: your name tag "${heroTag.textContent?.trim()}" overlaps your card ${(c as HTMLElement).dataset.card ?? ''}`); break; }
    for (const d of [...document.querySelectorAll('.dealer-btn')].filter(vis)) for (const c of heroCards) if (inter(R(d), RF(c))) { out.push(`${tag}: dealer button overlaps your card ${(c as HTMLElement).dataset.card ?? ''}`); break; }
    // every stack label must say "chips"
    for (const c of [...document.querySelectorAll('.tag-chips')].filter(vis)) if (!/chips/i.test(c.textContent ?? '')) out.push(`${tag}: stack label "${c.textContent?.trim()}" of ${name(c)} drops the word "chips"`);
    // truncated or clipped text
    const W = innerWidth;
    for (const e of [...document.querySelectorAll('body *')].filter(vis)) {
      const h = e as HTMLElement;
      const own = [...h.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim());
      if (!own) continue;
      const cs = getComputedStyle(h);
      const text = (h.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
      if (h.scrollWidth > h.clientWidth + 1 && cs.overflowX !== 'visible') { out.push(`${tag}: text "${text}" is truncated (${h.scrollWidth}>${h.clientWidth})`); continue; }
      const r = R(h);
      if (r.right > W + 0.5 || r.left < -0.5) { out.push(`${tag}: text "${text}" runs past the screen edge`); continue; }
      for (let p = h.parentElement; p && p !== document.body; p = p.parentElement) {
        const pcs = getComputedStyle(p);
        if (pcs.overflowX !== 'visible' || pcs.overflowY !== 'visible') {
          const pr = R(p);
          if ((pcs.overflowX !== 'visible' && (r.right > pr.right + 1 || r.left < pr.left - 1)) || (pcs.overflowY !== 'visible' && (r.bottom > pr.bottom + 1 || r.top < pr.top - 1))) { out.push(`${tag}: text "${text}" is clipped by .${(p as HTMLElement).className}`); }
          break;
        }
      }
    }
    return out;
  }, tag);
}

// Checklist #37: every seated player (incl. hero) has a visible chip stack docked to its name tag; the count badge is the tag's
// own "N chips" line. The stack must not overlap bets, cards, pot, banners, badges, other tags or other stacks, and stays on screen.
export async function seatStackProblems(page: Page, tag: string): Promise<string[]> {
  return page.evaluate((tag) => {
    const out: string[] = [];
    const vis = (e: Element) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05; };
    const seats = [...document.querySelectorAll('.seat:not(.empty)')];
    const hero = document.querySelector('.hero');
    const stacks = [...document.querySelectorAll('.seat-stack')].filter(vis);
    const expected = seats.length + (hero && hero.querySelector('.hero-cards .card') ? 1 : 0);
    if (stacks.length < expected) out.push(`${tag}: ${stacks.length} visible chip stacks for ${expected} seated players`);
    const others = [...document.querySelectorAll('.bet:not(.bet-ghost), .card, .tag, .pot, .result, .tag-status, .won-pill, .dealer-btn')].filter(vis);
    const hit = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    for (const st of stacks) {
      const id = st.getAttribute('data-testid');
      const img = st.querySelector('img') ?? st;
      const own = st.closest('.seat, .hero');
      if (!own) out.push(`${tag}: ${id} is not attached to a seat`);
      if (st.closest('.tag')) out.push(`${tag}: ${id} is still docked on a name tag instead of the felt`);
      if (st.getAttribute('data-corner') === 'fallback') out.push(`${tag}: ${id} found no free spot on the felt (fallback placement)`);
      if (st.querySelectorAll('img').length < 1) out.push(`${tag}: ${id} has no chips`);
      if (img.getBoundingClientRect().height < 16) out.push(`${tag}: ${id} chip stack is under 16 px tall`);
      if (!vis(img) || img.getBoundingClientRect().width < 10) out.push(`${tag}: ${id} has no visible chip image`);
      const badge = own?.querySelector('.tag .tag-chips');
      if (!badge || !vis(badge) || !/chips/i.test(badge.textContent ?? '')) out.push(`${tag}: ${id} tag has no visible "chips" count`);
      else if (parseFloat(getComputedStyle(badge).fontSize) < 11) out.push(`${tag}: ${id} count text under 11px`);
      const r = img.getBoundingClientRect();
      if (r.left < -0.5 || r.right > innerWidth + 0.5 || r.top < -0.5 || r.bottom > innerHeight + 0.5) out.push(`${tag}: ${id} off screen [${[r.left, r.top, r.right, r.bottom].map(Math.round)}]`);
      for (const o of others) {
        if (o === own) continue;
        if (hit(r, ((o.matches('.card') && o.querySelector(':scope > .card-lift')) || o).getBoundingClientRect())) out.push(`${tag}: ${id} overlaps ${(o as HTMLElement).className || o.tagName} "${(o.textContent ?? '').trim().slice(0, 18)}"`);
      }
      for (const o of stacks) if (o !== st && hit(r, o.getBoundingClientRect())) out.push(`${tag}: ${id} overlaps ${o.getAttribute('data-testid')}`);
    }
    return [...new Set(out)];
  }, tag);
}
