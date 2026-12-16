// Shared figures, drawn fresh from simple shapes (circles, ellipses, curves). Each style's "look" decides how a
// shape is inked (outline), painted (flat / gloss gradient / halftone), shaded, and how eyes and mouths are drawn.
import { el, tint, mix } from './svg.mjs';
import { SIZE } from '../config.mjs';

/** Draw one filled part: paint, then the style's shadow clipped to the part, then the outline on top. */
export function part(doc, look, shape, base, box, opt = {}) {
  const fill = opt.flat ? base : look.paint(doc, base);
  const ink = opt.noInk ? null : look.outline(base);
  let s = shape({ fill });
  const sh = opt.noShade || !box ? null : look.shadow(doc, base);
  if (sh) {
    const cid = doc.id('c');
    doc.def(el('clipPath', { id: cid }, shape({})));
    const [x, y, w, h] = box;
    s += el('ellipse', { cx: x + w * 1.2, cy: y + h * 0.55, rx: w * 0.52, ry: h * 0.9, fill: sh, 'clip-path': 'url(#' + cid + ')' });
  }
  if (ink) s += shape({ fill: 'none', stroke: ink.stroke, 'stroke-width': opt.sw ?? ink.width, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
  return s;
}
export const P = (d) => (a) => el('path', { d, ...a });
export const C = (cx, cy, r) => (a) => el('circle', { cx, cy, r, ...a });
export const E = (cx, cy, rx, ry) => (a) => el('ellipse', { cx, cy, rx, ry, ...a });
export const mirror = (d) => d.replace(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g, (_, x, y) => (200 - Number(x)) + ' ' + y);
const line = (look, d, base, w = 2) => { const ink = look.outline(base); return el('path', { d, fill: 'none', stroke: ink ? ink.stroke : tint(base, -0.45), 'stroke-width': ink ? Math.max(1.6, ink.width * 0.6) : w, 'stroke-linecap': 'round' }); };

// ---- seated mini-figure, front view, 200x200. Head at (100,66); the CSS rail covers y 148-192 ----
const HAIR_BACK = {
  puff: (c) => [C(100, 12, 22), C(78, 20, 17), C(122, 20, 17), C(88, 4, 14), C(112, 4, 14)].map((s) => ({ s, box: null })),
  braid: () => [E(146, 86, 9, 11), E(148, 102, 9, 11), E(149, 118, 9, 11), E(148, 134, 8, 10)].map((s) => ({ s, box: null })),
  curls: () => [C(54, 72, 13), C(52, 90, 12), C(60, 106, 11), C(146, 72, 13), C(148, 90, 12), C(140, 106, 11)].map((s) => ({ s, box: null })),
  bob: () => [{ s: P('M50 70 Q48 16 100 14 Q152 16 150 70 L152 106 Q134 112 126 102 L74 102 Q66 112 48 106 Z'), box: [48, 14, 104, 98] }],
};
const HAIR_FRONT = {
  puff: () => [P('M56 60 Q60 26 100 24 Q140 26 144 60 Q130 40 100 40 Q70 40 56 60 Z')],
  temples: () => [P('M56 62 Q54 20 100 18 Q146 20 144 62 Q136 40 100 36 Q64 40 56 62 Z')],
  saltpepper: () => [P('M56 62 Q54 20 100 18 Q146 20 144 62 Q138 42 114 38 Q100 44 84 38 Q64 42 56 62 Z')],
  quiff: () => [P('M54 70 Q50 20 100 18 Q150 20 146 70 Q142 52 130 44 Q112 52 88 44 Q70 48 60 60 Q56 64 54 70 Z'), P('M66 36 Q84 2 132 16 Q120 22 112 32 Q92 26 66 36 Z')],
  braid: () => [P('M54 72 Q50 16 104 16 Q150 20 146 72 Q140 44 120 34 Q96 46 66 46 Q58 56 54 72 Z')],
  curls: () => [P('M54 70 Q50 18 100 16 Q150 18 146 70 Q140 48 100 40 Q60 48 54 70 Z'), C(66, 40, 11), C(82, 30, 11), C(100, 27, 11), C(118, 30, 11), C(134, 40, 11)],
  bob: () => [P('M58 52 Q60 20 100 18 Q140 20 142 52 Q120 46 100 50 Q80 46 58 52 Z')],
  bald: () => [P('M55 60 Q53 74 58 84 L63 82 Q60 72 62 62 Z'), P(mirror('M55 60 Q53 74 58 84 L63 82 Q60 72 62 62 Z'))],
};
const BEARD = {
  full: 'M56 70 Q56 118 100 122 Q144 118 144 70 Q138 98 120 100 Q100 108 80 100 Q62 98 56 70 Z',
  saltpepper: 'M58 74 Q60 116 100 120 Q140 116 142 74 Q136 98 120 100 Q100 106 80 100 Q64 98 58 74 Z',
  trim: 'M60 80 Q66 112 100 114 Q134 112 140 80 Q132 102 100 105 Q68 102 60 80 Z',
};

export function seatedFigure(doc, look, ch) {
  const [W, H] = SIZE.avatar;
  const R = 44, s = look.headScale ?? 1;
  const out = [];
  const head = [];
  // body
  const jacket = look.recolor ? look.recolor(ch.jacket) : ch.jacket;
  out.push(part(doc, look, P('M44 200 L50 146 Q54 116 100 112 Q146 116 150 146 L156 200 Z'), jacket, [44, 112, 112, 88]));
  out.push(part(doc, look, P('M86 115 L100 148 L114 115 Z'), ch.shirt, null, { noShade: true }));
  out.push(line(look, 'M86 115 L97 152', jacket), line(look, 'M114 115 L103 152', jacket));
  if (look.badge) out.push(look.badge(doc, 126, 132));
  const arm = 'M54 126 Q36 146 50 160 Q62 167 84 152 L82 140 Q68 144 66 134 Z';
  out.push(part(doc, look, P(arm), jacket, [36, 126, 48, 41]), part(doc, look, P(mirror(arm)), jacket, [116, 126, 48, 41]));
  out.push(part(doc, look, E(88, 147, 10, 8), ch.skin, [78, 139, 20, 16]), part(doc, look, E(112, 147, 10, 8), ch.skin, [102, 139, 20, 16]));
  out.push(part(doc, look, P('M90 98 L110 98 L111 116 Q100 120 89 116 Z'), tint(ch.skin, -0.12), null, { noShade: true }));
  // head group (scaled around the head centre for styles with bigger heads)
  for (const b of (HAIR_BACK[ch.hairStyle] ?? (() => []))(ch)) head.push(part(doc, look, b.s, ch.hair, b.box));
  head.push(part(doc, look, E(57, 70, 7, 10), ch.skin, null), part(doc, look, E(143, 70, 7, 10), ch.skin, null));
  head.push(part(doc, look, E(100, 66, R, R * 0.96), ch.skin, [56, 24, 88, 84]));
  if (ch.hairStyle === 'bald') head.push(el('ellipse', { cx: 84, cy: 34, rx: 14, ry: 7, fill: '#ffffff', 'fill-opacity': 0.35, transform: 'rotate(-18 84 34)' }));
  if (ch.beard) head.push(part(doc, look, P(BEARD[ch.beard]), ch.beard === 'saltpepper' ? mix(ch.hair, '#ffffff', 0.15) : ch.hair, [56, 70, 88, 52]));
  if (ch.stubble) head.push(el('path', { d: BEARD.full, fill: ch.hair, 'fill-opacity': 0.22 }));
  if (ch.beard) head.push(part(doc, look, P('M84 90 Q100 83 116 90 Q108 96 100 92 Q92 96 84 90 Z'), ch.beard === 'saltpepper' ? '#5a5a62' : tint(ch.hair, -0.1), null, { noShade: true }));
  if (ch.laughLines) head.push(line(look, 'M64 76 q-4 4 -1 9', ch.skin, 1.4), line(look, 'M136 76 q4 4 1 9', ch.skin, 1.4));
  if (look.cheeks) head.push(look.cheeks(doc, ch, 76, 86), look.cheeks(doc, ch, 124, 86));
  head.push(look.eye(doc, ch, 83, 72, -1), look.eye(doc, ch, 117, 72, 1));
  head.push(look.brow(doc, ch, 83, 58, -1), look.brow(doc, ch, 117, 58, 1));
  head.push(el('path', { d: 'M100 80 q-3 5 1 6', fill: 'none', stroke: tint(ch.skin, -0.35), 'stroke-width': 1.8, 'stroke-linecap': 'round' }));
  head.push(look.mouth(doc, ch, 100, 95));
  for (const f of (HAIR_FRONT[ch.hairStyle] ?? (() => []))(ch)) head.push(part(doc, look, f, ch.hair, [54, 16, 92, 56]));
  if (ch.hairStyle === 'temples') head.push(el('ellipse', { cx: 58, cy: 58, rx: 4, ry: 9, fill: '#b9bac2' }), el('ellipse', { cx: 142, cy: 58, rx: 4, ry: 9, fill: '#b9bac2' }));
  if (ch.hairStyle === 'saltpepper') for (const [x, y] of [[70, 34], [86, 26], [104, 24], [122, 28], [136, 40], [78, 44], [128, 48]]) head.push(el('circle', { cx: x, cy: y, r: 2, fill: '#e9e9ee' }));
  if (ch.hairStyle === 'puff') for (const [x, y] of [[80, 18], [100, 8], [120, 18], [90, 2], [110, 2]]) head.push(el('path', { d: 'M' + (x - 6) + ' ' + y + ' q6 -5 12 0', fill: 'none', stroke: tint(ch.hair, 0.35), 'stroke-width': 1.6, 'stroke-linecap': 'round' }));
  if (ch.glasses === 'rect') head.push(el('g', { fill: '#ffffff', 'fill-opacity': 0.18, stroke: '#14141a', 'stroke-width': 2.6 }, el('rect', { x: 70, y: 63, width: 26, height: 18, rx: 4 }) + el('rect', { x: 104, y: 63, width: 26, height: 18, rx: 4 }) + el('path', { d: 'M96 70 L104 70', fill: 'none' })));
  if (ch.glasses === 'round') head.push(el('g', { fill: '#ffffff', 'fill-opacity': 0.18, stroke: '#7a4a1e', 'stroke-width': 2.6 }, el('circle', { cx: 83, cy: 72, r: 12 }) + el('circle', { cx: 117, cy: 72, r: 12 }) + el('path', { d: 'M95 71 Q100 67 105 71', fill: 'none' })));
  if (ch.earrings === 'hoop') head.push(el('circle', { cx: 57, cy: 84, r: 5, fill: 'none', stroke: '#f2c230', 'stroke-width': 2.4 }), el('circle', { cx: 143, cy: 84, r: 5, fill: 'none', stroke: '#f2c230', 'stroke-width': 2.4 }));
  if (ch.earrings === 'stud') head.push(el('circle', { cx: 57, cy: 80, r: 2.6, fill: '#f2c230' }), el('circle', { cx: 143, cy: 80, r: 2.6, fill: '#f2c230' }));
  out.push(s === 1 ? head.join('') : el('g', { transform: 'translate(100 66) scale(' + s + ') translate(-100 -66)' }, head.join('')));
  return look.wrap(doc, out.join(''), W, H);
}

// ---- the player seen from behind, 229x256: big round head of hair, ears, collar and the jacket back ----
export function backFigure(doc, look) {
  const [W, H] = SIZE.playerBack;
  const hero = look.hero;
  const out = [];
  out.push(part(doc, look, P('M22 256 L28 208 Q36 166 114 160 Q192 166 200 208 L206 256 Z'), hero.jacket, [22, 160, 184, 96]));
  out.push(hero.details(doc, look));
  out.push(part(doc, look, P('M98 136 L130 136 L132 166 Q114 172 96 166 Z'), tint(hero.skin, -0.15), null, { noShade: true }));
  out.push(part(doc, look, P('M80 164 Q114 182 148 164 L144 150 Q114 164 84 150 Z'), hero.collar, [80, 150, 68, 32]));
  // head group kept left of x ~176 in the top 40%: the hero's cards sit just right of the figure (hero-head check: 0 covered)
  const head = part(doc, look, E(46, 104, 10, 15), hero.skin, null) + part(doc, look, E(182, 104, 10, 15), hero.skin, null) +
    part(doc, look, C(114, 94, 68), hero.skin, [46, 26, 136, 136]) + hero.hair(doc, look);
  out.push(el('g', { transform: 'translate(91 102) scale(0.8) translate(-114 -94)' }, head));
  return look.wrap(doc, out.join(''), W, H);
}
