// Sticker Comic: die-cut sticker pop-art. Every piece has a thick white sticker border and a hard offset shadow,
// black comic ink, halftone-dot shading, sharp almond eyes, starbursts and lightning bolts.
import { el, tint } from '../../lib/svg.mjs';
import { part, P, C, E } from '../../lib/figure.mjs';
import { suitPath, star, sceneTable } from '../../lib/props.mjs';

const INK = '#111114', YEL = '#ffd23a', RED = '#e8323c', WHITE = '#ffffff';

const halftone = (doc, base) => 'url(#' + doc.once('h' + base, (id) => el('pattern', { id, width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(20)' }, el('circle', { cx: 3.5, cy: 3.5, r: 2.1, fill: tint(base, -0.5) }))) + ')';

const look = {
  outline: () => ({ stroke: INK, width: 2.8 }),
  paint: (doc, base) => base,
  shadow: halftone,
  headScale: 1,
  eye: (doc, ch, x, y, side) =>
    el('path', { d: 'M' + (x - 9) + ' ' + y + ' Q' + x + ' ' + (y - 10) + ' ' + (x + 9) + ' ' + y + ' Q' + x + ' ' + (y + 8) + ' ' + (x - 9) + ' ' + y + ' Z', fill: WHITE, stroke: INK, 'stroke-width': 1.6 }) +
    el('circle', { cx: x + side, cy: y, r: 4.6, fill: ch.eye }) + el('circle', { cx: x + side, cy: y, r: 2.2, fill: INK }) + el('circle', { cx: x - 1 + side, cy: y - 2, r: 1.2, fill: WHITE }) +
    el('path', { d: 'M' + (x - 10) + ' ' + (y - 1) + ' Q' + x + ' ' + (y - 11) + ' ' + (x + 10) + ' ' + (y - 1) + ' l' + (side * 4) + ' -4', fill: 'none', stroke: INK, 'stroke-width': 3.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
  brow: (doc, ch, x, y, side) => el('path', { d: 'M' + (x - 9 * side) + ' ' + (y + 3) + ' L' + (x + 2 * side) + ' ' + (y - 3) + ' L' + (x + 9 * side) + ' ' + (y - 1), fill: 'none', stroke: INK, 'stroke-width': 3, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }),
  mouth: (doc, ch, x, y) => el('path', { d: 'M' + (x - 8) + ' ' + y + ' Q' + (x + 1) + ' ' + (y + 6) + ' ' + (x + 9) + ' ' + (y - 4), fill: 'none', stroke: INK, 'stroke-width': 2.8, 'stroke-linecap': 'round' }) +
    el('path', { d: 'M' + (x + 7) + ' ' + (y - 6) + ' l4 1', fill: 'none', stroke: INK, 'stroke-width': 2, 'stroke-linecap': 'round' }),
  wrap: (doc, body, w, h) => {
    const id = doc.once('sticker', (fid) => el('filter', { id: fid, x: '-10%', y: '-10%', width: '120%', height: '120%' },
      el('feMorphology', { in: 'SourceAlpha', operator: 'dilate', radius: Math.max(3, Math.round(w / 40)), result: 'd' }) + el('feFlood', { 'flood-color': WHITE }) + el('feComposite', { in2: 'd', operator: 'in', result: 'w' }) +
      el('feOffset', { in: 'd', dx: 3, dy: 4, result: 'o' }) + el('feFlood', { 'flood-color': INK, 'flood-opacity': 0.55 }) + el('feComposite', { in2: 'o', operator: 'in', result: 's' }) +
      el('feMerge', {}, el('feMergeNode', { in: 's' }) + el('feMergeNode', { in: 'w' }) + el('feMergeNode', { in: 'SourceGraphic' }))));
    return el('g', { filter: 'url(#' + id + ')' }, el('g', { transform: 'translate(' + w / 2 + ' ' + h / 2 + ') scale(0.94) rotate(-2) translate(' + -w / 2 + ' ' + -h / 2 + ')' }, body));
  },
  chipEdge: (doc, cx, cy, r) => { let s = ''; for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3 + 0.5; s += el('path', { d: star(cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8, 9, 4, 0.4), fill: YEL, stroke: INK, 'stroke-width': 1.6 }); } return s; },
  chipCenter: (doc, cx, cy, r) => el('path', { d: star(cx, cy, r * 1.1), fill: YEL, stroke: INK, 'stroke-width': 2.4, 'stroke-linejoin': 'round' }),
  stackStripe: (doc, x, y) => [-30, 0, 30].map((dx) => el('path', { d: 'M' + (x + dx - 6) + ' ' + (y + 8) + ' l6 7 l6 -7', fill: 'none', stroke: YEL, 'stroke-width': 3, 'stroke-linejoin': 'round' })).join(''),
  awardMark: (doc, x, y, r) => el('path', { d: 'M' + (x + r * 0.2) + ' ' + (y - r) + ' L' + (x - r * 0.6) + ' ' + (y + r * 0.15) + ' L' + x + ' ' + (y + r * 0.15) + ' L' + (x - r * 0.2) + ' ' + (y + r) + ' L' + (x + r * 0.6) + ' ' + (y - r * 0.15) + ' L' + x + ' ' + (y - r * 0.15) + ' Z', fill: YEL, stroke: INK, 'stroke-width': 2.2, 'stroke-linejoin': 'round' }),
  ribbon: [RED, '#2a7fff'],
  awardBase: INK,
  badge: (doc, x, y) => el('path', { d: star(x, y, 7), fill: YEL, stroke: INK, 'stroke-width': 1.4 }),
  hero: {
    jacket: '#2e2e38', collar: '#45454f', skin: '#efc19a',
    details: (doc, l) => el('path', { d: 'M114 166 L114 256', stroke: INK, 'stroke-width': 2.4 }) + el('path', { d: 'M40 214 Q60 206 70 226 M188 214 Q168 206 158 226', fill: 'none', stroke: '#5a5a66', 'stroke-width': 3, 'stroke-linecap': 'round' }) +
      el('path', { d: star(150, 214, 18), fill: YEL, stroke: INK, 'stroke-width': 2.6, 'stroke-linejoin': 'round' }),
    hair: (doc, l) => part(doc, l, P('M46 106 Q38 50 92 30 Q120 18 150 30 Q132 34 128 42 Q170 44 174 100 Q176 132 158 148 Q114 162 66 148 Q44 132 46 106 Z'), '#e8742c', [38, 18, 148, 144]) +
      el('path', { d: 'M78 52 Q98 40 120 42 M150 60 Q166 74 168 96 M60 96 Q62 80 72 70', fill: 'none', stroke: INK, 'stroke-width': 2.6, 'stroke-linecap': 'round' }) + el('path', { d: 'M88 40 Q104 34 118 38', fill: 'none', stroke: '#ffd9a8', 'stroke-width': 4, 'stroke-linecap': 'round' }),
  },
};

function cardBack(doc) {
  const d = doc.id('d');
  doc.def(el('pattern', { id: d, width: 9, height: 9, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, el('circle', { cx: 4.5, cy: 4.5, r: 2.4, fill: RED, 'fill-opacity': 0.55 })));
  return el('rect', { x: 2, y: 2, width: 138, height: 189, rx: 12, fill: WHITE, stroke: INK, 'stroke-width': 2 }) +
    el('rect', { x: 10, y: 10, width: 122, height: 173, rx: 7, fill: YEL, stroke: INK, 'stroke-width': 3 }) + el('rect', { x: 10, y: 10, width: 122, height: 173, rx: 7, fill: 'url(#' + d + ')' }) +
    el('path', { d: star(71, 96, 46, 12, 0.66), fill: RED, stroke: INK, 'stroke-width': 3.4, 'stroke-linejoin': 'round' }) +
    look.awardMark(doc, 71, 96, 24);
}
const cardFace = (doc) => {
  const d = doc.id('d');
  doc.def(el('pattern', { id: d, width: 6, height: 6, patternUnits: 'userSpaceOnUse' }, el('circle', { cx: 3, cy: 3, r: 1.3, fill: '#ff5c8a', 'fill-opacity': 0.35 })));
  return el('rect', { x: 3.5, y: 3.5, width: 93, height: 133, rx: 7, fill: 'none', stroke: INK, 'stroke-width': 3 }) + el('path', { d: 'M96 70 L96 136 L40 136 Q80 120 96 70 Z', fill: 'url(#' + d + ')' });
};
function felt(doc) {
  const p = doc.id('f');
  doc.def(el('pattern', { id: p, width: 18, height: 18, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, el('circle', { cx: 9, cy: 9, r: 3, fill: '#ff8a3a', 'fill-opacity': 0.18 })));
  return el('rect', { width: 1024, height: 576, fill: '#ffe9a8' }) + el('rect', { width: 1024, height: 576, fill: 'url(#' + p + ')' });
}
function scene(doc, galaxy) {
  let b = el('rect', { width: 1600, height: 1118, fill: galaxy ? '#24245a' : '#ff5c8a' });
  for (let i = 0; i < 16; i++) {
    const a0 = (i * Math.PI) / 8, a1 = a0 + Math.PI / 16, cx = 800, cy = 560, R = 1400;
    b += el('path', { d: 'M800 560 L' + (cx + Math.cos(a0) * R).toFixed(0) + ' ' + (cy + Math.sin(a0) * R).toFixed(0) + ' L' + (cx + Math.cos(a1) * R).toFixed(0) + ' ' + (cy + Math.sin(a1) * R).toFixed(0) + ' Z', fill: YEL, 'fill-opacity': galaxy ? 0.12 : 0.28 });
  }
  if (galaxy) for (const [x, y, r] of [[180, 160, 30], [1380, 200, 36], [300, 860, 24], [1260, 900, 28], [820, 90, 20]]) b += el('path', { d: star(x, y, r), fill: YEL, stroke: INK, 'stroke-width': 5, 'stroke-linejoin': 'round' });
  const ht = doc.id('t');
  doc.def(el('pattern', { id: ht, width: 22, height: 22, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, el('circle', { cx: 11, cy: 11, r: 3.6, fill: galaxy ? '#ffffff' : '#e8323c', 'fill-opacity': 0.16 })));
  b += sceneTable({ rim: '#16161c', rimInk: INK, rimInkW: 6, outerEdge: WHITE, trim: { stroke: YEL, 'stroke-width': 6, 'stroke-opacity': 0.8 }, felt: galaxy ? '#3a3a8a' : '#ffc43d', feltOverlay: 'url(#' + ht + ')' });
  return b;
}

export default {
  id: 'sticker-comic',
  label: 'Sticker Comic',
  tokens: { '--felt-1': '#ffe9a8', '--felt-2': '#ffd27a', '--felt-3': '#f2a64a', '--rim-1': '#111114', '--rim-2': '#e8323c', '--card-face': '#ffffff', '--card-red': '#d0121f', '--card-black': '#111114' },
  look,
  chipColors: { chip_pink: '#ff4f8b', chip_blue: '#2a7fff', chip_black: '#26262e' },
  cardBack, cardFace, felt, scene,
};
