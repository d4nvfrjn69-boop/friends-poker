// Shared prop shapes (chips, stacks, awards). Styles give the look and their own trim; the shapes are simple geometry.
import { el, tint } from './svg.mjs';
import { part, C, E, P } from './figure.mjs';
import { SIZE, METALS } from '../config.mjs';

export function chip(doc, look, color) {
  const [W, H] = SIZE.chip;
  const c = W / 2, r = 54;
  let b = part(doc, look, C(c, c, r), color, [c - r, c - r, 2 * r, 2 * r], { sw: (look.outline(color)?.width ?? 0) * 1.4 });
  b += look.chipEdge(doc, c, c, r, color);
  b += part(doc, look, C(c, c, r * 0.56), tint(color, 0.25), null, { noShade: true });
  b += look.chipCenter(doc, c, c, r * 0.36, color);
  return look.wrap(doc, b, W, H);
}

export function chipsStack(doc, look, colors) {
  const [W, H] = SIZE.chipsStack;
  let b = '';
  const stacks = [[70, 5, colors[0]], [192, 7, colors[1]], [314, 4, colors[2]]];
  for (const [x, n, col] of stacks) {
    for (let i = 0; i < n; i++) {
      const y = 116 - i * 15;
      b += part(doc, look, P('M' + (x - 52) + ' ' + y + ' L' + (x - 52) + ' ' + (y + 10) + ' A52 15 0 0 0 ' + (x + 52) + ' ' + (y + 10) + ' L' + (x + 52) + ' ' + y + ' Z'), tint(col, -0.25), null, { noShade: true });
      b += part(doc, look, E(x, y, 52, 15), col, [x - 52, y - 15, 104, 30]);
      b += look.stackStripe(doc, x, y, col);
    }
  }
  return look.wrap(doc, b, W, H);
}

export function award(doc, look, a) {
  const [W, H] = SIZE.award;
  const m = METALS[a.metal];
  let b = '';
  if (a.shape === 'trophy') {
    b += part(doc, look, P('M34 26 L94 26 Q94 72 64 80 Q34 72 34 26 Z'), m, [34, 26, 60, 54]);
    b += part(doc, look, P('M34 34 Q14 34 18 52 Q22 64 38 62'), 'none', null, { flat: true, noShade: true, sw: 6 });
    b += part(doc, look, P('M94 34 Q114 34 110 52 Q106 64 90 62'), 'none', null, { flat: true, noShade: true, sw: 6 });
    b += el('path', { d: 'M34 34 Q14 34 18 52 Q22 64 38 62 M94 34 Q114 34 110 52 Q106 64 90 62', fill: 'none', stroke: m, 'stroke-width': 5, 'stroke-linecap': 'round' });
    b += part(doc, look, P('M56 80 L72 80 L74 98 L54 98 Z'), tint(m, -0.2), null, { noShade: true });
    b += part(doc, look, P('M36 98 L92 98 L96 114 L32 114 Z'), look.awardBase ?? '#3b2a4a', [32, 98, 64, 16]);
    b += look.awardMark(doc, 64, 48, 13, m);
  } else if (a.shape === 'medal') {
    b += part(doc, look, P('M40 8 L60 8 L70 52 L50 52 Z'), look.ribbon[0], null, { noShade: true });
    b += part(doc, look, P('M88 8 L68 8 L58 52 L78 52 Z'), look.ribbon[1], null, { noShade: true });
    b += part(doc, look, C(64, 82, 34), m, [30, 48, 68, 68]);
    b += part(doc, look, C(64, 82, 22), tint(m, 0.3), null, { noShade: true });
    b += look.awardMark(doc, 64, 82, 12, m);
  } else {
    b += part(doc, look, P('M64 10 L110 30 L104 84 Q90 108 64 118 Q38 108 24 84 L18 30 Z'), m, [18, 10, 92, 108]);
    b += part(doc, look, P('M64 24 L98 39 L93 80 Q82 98 64 106 Q46 98 35 80 L30 39 Z'), tint(m, 0.28), null, { noShade: true });
    b += look.awardMark(doc, 64, 64, 16, m);
  }
  return look.wrap(doc, b, W, H);
}

/** Spade/heart/club/diamond path centred at (x,y), size s (height ~ 2s). Used by card backs and marks. */
export function suitPath(suit, x, y, s) {
  const k = s / 10, T = (px, py) => (x + px * k).toFixed(1) + ' ' + (y + py * k).toFixed(1);
  if (suit === 'h') return 'M' + T(0, 9) + ' C' + T(-14, -1) + ' ' + T(-8, -12) + ' ' + T(0, -5) + ' C' + T(8, -12) + ' ' + T(14, -1) + ' ' + T(0, 9) + ' Z';
  if (suit === 'd') return 'M' + T(0, -10) + ' L' + T(8, 0) + ' L' + T(0, 10) + ' L' + T(-8, 0) + ' Z';
  if (suit === 's') return 'M' + T(0, -10) + ' C' + T(14, 0) + ' ' + T(9, 10) + ' ' + T(1, 4) + ' L' + T(3, 10) + ' L' + T(-3, 10) + ' L' + T(-1, 4) + ' C' + T(-9, 10) + ' ' + T(-14, 0) + ' ' + T(0, -10) + ' Z';
  return 'M' + T(-1, 3) + ' C' + T(-8, 9) + ' ' + T(-13, -2) + ' ' + T(-4, -1) + ' C' + T(-9, -8) + ' ' + T(9, -8) + ' ' + T(4, -1) + ' C' + T(13, -2) + ' ' + T(8, 9) + ' ' + T(1, 3) + ' L' + T(3, 10) + ' L' + T(-3, 10) + ' Z';
}
export function star(x, y, r, n = 5, inner = 0.45) {
  let d = '';
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n, rr = i % 2 ? r * inner : r;
    d += (i ? 'L' : 'M') + (x + Math.cos(a) * rr).toFixed(1) + ' ' + (y + Math.sin(a) * rr).toFixed(1);
  }
  return d + 'Z';
}

/** The table inside the landscape scene, at the exact place the app's seats expect it (same oval as the art it replaced:
 *  rim 90..1510 x 184..957, felt 198..1401 x 264..849 in the 1600x1118 scene). */
export const TABLE = { cx: 800, rimCy: 570, rimRx: 710, rimRy: 386, feltCy: 556, feltRx: 602, feltRy: 292 };
export function sceneTable({ rim, rimInk, rimInkW = 0, trim, felt, feltOverlay = '', outerEdge = '' }) {
  const T = TABLE;
  return el('ellipse', { cx: T.cx, cy: T.rimCy + 22, rx: T.rimRx, ry: T.rimRy, fill: '#000000', 'fill-opacity': 0.35 }) +
    (outerEdge ? el('ellipse', { cx: T.cx, cy: T.rimCy, rx: T.rimRx + 10, ry: T.rimRy + 10, fill: outerEdge }) : '') +
    el('ellipse', { cx: T.cx, cy: T.rimCy, rx: T.rimRx, ry: T.rimRy, fill: rim, stroke: rimInk, 'stroke-width': rimInkW || undefined }) +
    (trim ? el('ellipse', { cx: T.cx, cy: T.rimCy - 6, rx: T.rimRx - 50, ry: T.rimRy - 44, fill: 'none', ...trim }) : '') +
    el('ellipse', { cx: T.cx, cy: T.feltCy, rx: T.feltRx, ry: T.feltRy, fill: felt, stroke: rimInk, 'stroke-width': rimInkW ? rimInkW * 0.6 : undefined }) +
    (feltOverlay ? el('ellipse', { cx: T.cx, cy: T.feltCy, rx: T.feltRx, ry: T.feltRy, fill: feltOverlay }) : '');
}
