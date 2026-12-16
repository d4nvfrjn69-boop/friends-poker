// Toon Ink: Saturday-morning cartoon. Thick black ink outlines, flat colours, one hard cel shadow, cream paper.
import { el, tint } from '../../lib/svg.mjs';
import { part, P, C, E } from '../../lib/figure.mjs';
import { suitPath, star, sceneTable } from '../../lib/props.mjs';

const INK = '#1a1a1f', CREAM = '#f6eedb', RED = '#c8343a';

const look = {
  outline: () => ({ stroke: INK, width: 3.6 }),
  paint: (doc, base) => base,
  shadow: (doc, base) => tint(base, -0.3),
  headScale: 1,
  eye: (doc, ch, x, y, side) =>
    el('ellipse', { cx: x, cy: y + 1, rx: 5.5, ry: 7.5, fill: INK }) + el('circle', { cx: x - 1.8 * side, cy: y - 2.5, r: 2.2, fill: '#fff' }) +
    el('path', { d: 'M' + (x - 8) + ' ' + (y - 6) + ' Q' + x + ' ' + (y - 11) + ' ' + (x + 8) + ' ' + (y - 6), fill: 'none', stroke: INK, 'stroke-width': 3, 'stroke-linecap': 'round' }),
  brow: (doc, ch, x, y, side) => el('path', { d: 'M' + (x - 9) + ' ' + (y + 2 * side * -1 + 2) + ' L' + (x + 9) + ' ' + (y + 2 * side), fill: 'none', stroke: INK, 'stroke-width': 3.6, 'stroke-linecap': 'round' }),
  mouth: (doc, ch, x, y) => el('path', { d: 'M' + (x - 9) + ' ' + (y - 2) + ' Q' + x + ' ' + (y + 7) + ' ' + (x + 9) + ' ' + (y - 2), fill: 'none', stroke: INK, 'stroke-width': 2.8, 'stroke-linecap': 'round' }),
  wrap: (doc, body) => body,
  chipEdge: (doc, cx, cy, r) => {
    let s = '';
    for (let i = 0; i < 8; i++) { const a = (i * 45 * Math.PI) / 180; s += el('rect', { x: cx - 6, y: cy - r + 2, width: 12, height: 15, rx: 3, fill: CREAM, stroke: INK, 'stroke-width': 2.4, transform: 'rotate(' + i * 45 + ' ' + cx + ' ' + cy + ')' }); void a; }
    return s;
  },
  chipCenter: (doc, cx, cy, r) => el('path', { d: suitPath('s', cx, cy, r * 0.9), fill: INK }),
  stackStripe: (doc, x, y) => [-30, 0, 30].map((dx) => el('rect', { x: x + dx - 5, y: y + 9, width: 10, height: 7, rx: 2, fill: CREAM, stroke: INK, 'stroke-width': 1.6 })).join(''),
  awardMark: (doc, x, y, r) => el('path', { d: star(x, y, r), fill: CREAM, stroke: INK, 'stroke-width': 2.6, 'stroke-linejoin': 'round' }),
  ribbon: [RED, '#2f6fd0'],
  awardBase: '#3a2a20',
  hero: {
    jacket: RED, collar: INK, skin: '#e2b48c',
    details: (doc, l) =>
      part(doc, l, P('M22 256 L28 208 Q32 186 52 174 L66 256 Z'), CREAM, [22, 174, 44, 82]) + part(doc, l, P('M206 256 L200 208 Q196 186 176 174 L162 256 Z'), CREAM, [162, 174, 44, 82]) +
      el('path', { d: 'M28 240 L200 240', stroke: CREAM, 'stroke-width': 7 }) + el('path', { d: 'M28 240 L200 240', stroke: INK, 'stroke-width': 1.6, 'stroke-dasharray': '0' , fill: 'none'}) +
      el('path', { d: 'M114 170 L114 256', stroke: INK, 'stroke-width': 2.4 }),
    hair: (doc, l) => part(doc, l, P('M44 104 Q40 60 60 44 L56 22 L78 34 L84 10 L102 28 L116 4 L128 28 L148 10 L150 36 L172 24 L168 50 Q190 70 184 106 Q180 132 160 146 Q114 160 68 146 Q48 132 44 104 Z'), '#1e1a22', [40, 4, 150, 156]),
  },
};

function cardBack(doc) {
  const hatch = doc.id('h');
  doc.def(el('pattern', { id: hatch, width: 10, height: 10, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, el('path', { d: 'M0 0 L0 10', stroke: INK, 'stroke-width': 2.2, 'stroke-opacity': 0.4 })));
  return el('rect', { x: 3, y: 3, width: 136, height: 187, rx: 13, fill: CREAM, stroke: INK, 'stroke-width': 5 }) +
    el('rect', { x: 13, y: 13, width: 116, height: 167, rx: 8, fill: RED, stroke: INK, 'stroke-width': 3.5 }) +
    el('rect', { x: 13, y: 13, width: 116, height: 167, rx: 8, fill: 'url(#' + hatch + ')' }) +
    el('circle', { cx: 71, cy: 96, r: 34, fill: CREAM, stroke: INK, 'stroke-width': 4 }) +
    el('path', { d: suitPath('s', 71, 96, 22), fill: INK }) +
    [[30, 32], [112, 32], [30, 161], [112, 161]].map(([x, y]) => el('path', { d: star(x, y, 9), fill: CREAM, stroke: INK, 'stroke-width': 2 })).join('');
}
const cardFace = () =>
  el('rect', { x: 4, y: 4, width: 92, height: 132, rx: 8, fill: 'none', stroke: INK, 'stroke-width': 2.4, 'stroke-opacity': 0.85 }) +
  el('path', { d: 'M78 128 q8 -2 12 -10 M84 132 q6 -2 8 -8', fill: 'none', stroke: INK, 'stroke-width': 1.6, 'stroke-opacity': 0.35, 'stroke-linecap': 'round' });

function felt(doc) {
  const p = doc.id('f');
  doc.def(el('pattern', { id: p, width: 28, height: 28, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(30)' }, el('path', { d: 'M0 6 L14 6 M14 20 L28 20', stroke: INK, 'stroke-width': 2, 'stroke-opacity': 0.08, 'stroke-linecap': 'round' })));
  return el('rect', { width: 1024, height: 576, fill: '#efe7d2' }) + el('rect', { width: 1024, height: 576, fill: 'url(#' + p + ')' }) +
    el('ellipse', { cx: 512, cy: 288, rx: 470, ry: 250, fill: 'none', stroke: INK, 'stroke-width': 5, 'stroke-opacity': 0.25, 'stroke-dasharray': '26 18' });
}
function scene(doc, galaxy) {
  const p = doc.id('s');
  doc.def(el('pattern', { id: p, width: 60, height: 60, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, el('rect', { width: 12, height: 60, fill: RED, 'fill-opacity': 0.22 })));
  let b = el('rect', { width: 1600, height: 1118, fill: galaxy ? '#262a3a' : '#3c4050' }) + el('rect', { width: 1600, height: 1118, fill: 'url(#' + p + ')' });
  b += el('ellipse', { cx: 800, cy: 1180, rx: 900, ry: 520, fill: CREAM, 'fill-opacity': 0.1, stroke: INK, 'stroke-width': 8 });
  if (galaxy) for (const [x, y, r] of [[160, 140, 26], [420, 260, 16], [1200, 120, 30], [1420, 330, 18], [880, 80, 14], [260, 520, 14], [1340, 600, 22]]) b += el('path', { d: star(x, y, r), fill: '#ffe27a', stroke: INK, 'stroke-width': 4 });
  else for (const [x, y] of [[200, 160], [1400, 160]]) b += el('path', { d: 'M' + x + ' 0 L' + (x - 160) + ' ' + (y + 600) + ' L' + (x + 160) + ' ' + (y + 600) + ' Z', fill: CREAM, 'fill-opacity': 0.07 });
  const h = doc.id('t');
  doc.def(el('pattern', { id: h, width: 30, height: 30, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(30)' }, el('path', { d: 'M0 8 L15 8 M15 22 L30 22', stroke: INK, 'stroke-width': 2.4, 'stroke-opacity': 0.08, 'stroke-linecap': 'round' })));
  b += sceneTable({ rim: '#28282f', rimInk: INK, rimInkW: 9, trim: { stroke: CREAM, 'stroke-width': 5, 'stroke-dasharray': '22 16', 'stroke-opacity': 0.55 }, felt: galaxy ? '#d8cfe8' : '#ebe6d6', feltOverlay: 'url(#' + h + ')' });
  return b;
}

export default {
  id: 'toon-ink',
  label: 'Toon Ink',
  tokens: { '--felt-1': '#f1ecdc', '--felt-2': '#d9d2bf', '--felt-3': '#a9a28f', '--rim-1': '#28282f', '--rim-2': '#5a5a66', '--card-face': '#fffaf0', '--card-red': '#b3161f', '--card-black': '#141418' },
  look,
  chipColors: { chip_pink: '#ff4f8b', chip_blue: '#2f8fe0', chip_black: '#2a2a33' },
  cardBack, cardFace, felt, scene,
};
