// Bubble Bounce: soft, round, glossy toy look. No black ink: soft darker rims, gradient "gummy" fills,
// bigger heads, big sparkly anime eyes, blush, pastel colours and bubbles.
import { el, tint } from '../../lib/svg.mjs';
import { part, P, C, E } from '../../lib/figure.mjs';
import { suitPath, star, sceneTable } from '../../lib/props.mjs';

const WHITE = '#ffffff', PINK = '#ff7cc3', LAV = '#9b7fe6';

const gloss = (doc, base) => 'url(#' + doc.once('g' + base, (id) => el('radialGradient', { id, cx: '32%', cy: '28%', r: '80%' },
  el('stop', { offset: '0', 'stop-color': tint(base, 0.42) }) + el('stop', { offset: '0.55', 'stop-color': base }) + el('stop', { offset: '1', 'stop-color': tint(base, -0.22) }))) + ')';

const look = {
  outline: (base) => ({ stroke: tint(base === 'none' ? '#888888' : base, -0.38), width: 1.8 }),
  paint: gloss,
  shadow: () => null,
  headScale: 1.08,
  recolor: (c) => tint(c, 0.18),
  cheeks: (doc, ch, x, y) => el('ellipse', { cx: x, cy: y, rx: 8, ry: 5, fill: '#ff6f9a', 'fill-opacity': 0.42 }),
  eye: (doc, ch, x, y, side) => {
    const ir = 'url(#' + doc.once('i' + ch.eye, (id) => el('linearGradient', { id, x1: '0', y1: '0', x2: '0', y2: '1' }, el('stop', { offset: '0', 'stop-color': tint(ch.eye, -0.2) }) + el('stop', { offset: '1', 'stop-color': tint(ch.eye, 0.45) }))) + ')';
    return el('ellipse', { cx: x, cy: y, rx: 8, ry: 10, fill: WHITE }) + el('ellipse', { cx: x + side, cy: y + 1, rx: 6.4, ry: 8.4, fill: ir }) +
      el('ellipse', { cx: x + side, cy: y + 2, rx: 3, ry: 4, fill: '#16121c' }) + el('circle', { cx: x - 2 + side, cy: y - 3, r: 2.8, fill: WHITE }) + el('circle', { cx: x + 3 + side, cy: y + 4, r: 1.3, fill: WHITE }) +
      el('path', { d: 'M' + (x - 9) + ' ' + (y - 5) + ' Q' + x + ' ' + (y - 13) + ' ' + (x + 9) + ' ' + (y - 5), fill: 'none', stroke: '#2a1f30', 'stroke-width': 2.6, 'stroke-linecap': 'round' });
  },
  brow: (doc, ch, x, y) => el('path', { d: 'M' + (x - 7) + ' ' + (y + 1) + ' Q' + x + ' ' + (y - 4) + ' ' + (x + 7) + ' ' + (y + 1), fill: 'none', stroke: tint(ch.hair, -0.2), 'stroke-width': 2.2, 'stroke-linecap': 'round' }),
  mouth: (doc, ch, x, y) => el('path', { d: 'M' + (x - 8) + ' ' + (y - 3) + ' Q' + x + ' ' + (y - 1) + ' ' + (x + 8) + ' ' + (y - 3) + ' Q' + x + ' ' + (y + 10) + ' ' + (x - 8) + ' ' + (y - 3) + ' Z', fill: '#7a2a3a' }) +
    el('ellipse', { cx: x, cy: y + 3, rx: 4, ry: 2.4, fill: '#ff8fa8' }),
  wrap: (doc, body) => body,
  chipEdge: (doc, cx, cy, r) => { let s = ''; for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; s += el('circle', { cx: cx + Math.cos(a) * r * 0.8, cy: cy + Math.sin(a) * r * 0.8, r: 8, fill: WHITE, 'fill-opacity': 0.9 }); } return s; },
  chipCenter: (doc, cx, cy, r) => el('path', { d: suitPath('h', cx, cy, r), fill: WHITE }) + el('circle', { cx: cx - r * 0.4, cy: cy - r * 0.35, r: r * 0.18, fill: WHITE, 'fill-opacity': 0.8 }),
  stackStripe: (doc, x, y) => [-30, 0, 30].map((dx) => el('circle', { cx: x + dx, cy: y + 11, r: 4, fill: WHITE, 'fill-opacity': 0.85 })).join(''),
  awardMark: (doc, x, y, r) => el('path', { d: suitPath('h', x, y, r), fill: WHITE }),
  ribbon: [PINK, '#6fd3ff'],
  awardBase: LAV,
  hero: {
    jacket: LAV, collar: '#ffb3d9', skin: '#f3cdb0',
    details: (doc, l) => [190, 214, 238].map((y) => el('path', { d: 'M' + (y < 200 ? 34 : 26) + ' ' + y + ' Q114 ' + (y + 14) + ' ' + (y < 200 ? 194 : 202) + ' ' + y, fill: 'none', stroke: tint(LAV, -0.3), 'stroke-width': 2.6, 'stroke-linecap': 'round' })).join('') +
      el('ellipse', { cx: 70, cy: 196, rx: 22, ry: 8, fill: WHITE, 'fill-opacity': 0.3 }),
    hair: (doc, l) => {
      // one soft silhouette: rim pass under, fills on top, so the curls read as one fluffy cloud (no inner lines)
      const blob = [E(114, 92, 72, 64), C(84, 42, 26), C(114, 30, 28), C(144, 42, 26), C(60, 70, 22), C(168, 70, 22)];
      return blob.map((s) => s({ fill: '#4e3022', stroke: '#4e3022', 'stroke-width': 4 })).join('') + blob.map((s) => s({ fill: gloss(doc, '#7a4e36') })).join('') +
        el('ellipse', { cx: 92, cy: 34, rx: 24, ry: 10, fill: WHITE, 'fill-opacity': 0.35 });
    },
  },
};

function cardBack(doc) {
  const g = doc.id('b');
  doc.def(el('linearGradient', { id: g, x1: '0', y1: '0', x2: '1', y2: '1' }, el('stop', { offset: '0', 'stop-color': '#ff9bd2' }) + el('stop', { offset: '1', 'stop-color': '#8f7cf0' })));
  let b = el('rect', { x: 2, y: 2, width: 138, height: 189, rx: 20, fill: WHITE }) + el('rect', { x: 9, y: 9, width: 124, height: 175, rx: 15, fill: 'url(#' + g + ')' });
  for (const [x, y, r] of [[30, 34, 12], [112, 30, 8], [100, 160, 14], [36, 156, 9], [118, 104, 6], [22, 96, 5], [72, 26, 5]]) b += el('circle', { cx: x, cy: y, r, fill: WHITE, 'fill-opacity': 0.35 }) + el('circle', { cx: x - r * 0.35, cy: y - r * 0.35, r: r * 0.28, fill: WHITE, 'fill-opacity': 0.8 });
  b += el('path', { d: suitPath('h', 71, 98, 30), fill: WHITE, 'fill-opacity': 0.95 }) + el('path', { d: suitPath('h', 71, 98, 22), fill: PINK }) + el('ellipse', { cx: 61, cy: 86, rx: 6, ry: 4, fill: WHITE, 'fill-opacity': 0.8 });
  return b;
}
const cardFace = () =>
  el('rect', { x: 3, y: 3, width: 94, height: 134, rx: 14, fill: 'none', stroke: '#c8b8ff', 'stroke-width': 3 }) +
  [[60, 18, 5, '#ffb3d9'], [80, 30, 3.5, '#a8e6ff'], [18, 118, 4, '#a8e6ff'], [30, 128, 3, '#ffb3d9']].map(([x, y, r, c]) => el('circle', { cx: x, cy: y, r, fill: c, 'fill-opacity': 0.55 })).join('');

function felt(doc) {
  const p = doc.id('f');
  doc.def(el('pattern', { id: p, width: 64, height: 64, patternUnits: 'userSpaceOnUse' }, el('circle', { cx: 16, cy: 16, r: 6, fill: WHITE, 'fill-opacity': 0.25 }) + el('circle', { cx: 48, cy: 48, r: 4, fill: '#ff9bd2', 'fill-opacity': 0.25 })));
  return el('rect', { width: 1024, height: 576, fill: '#bfeee0' }) + el('rect', { width: 1024, height: 576, fill: 'url(#' + p + ')' });
}
function scene(doc, galaxy) {
  let b = el('rect', { width: 1600, height: 1118, fill: galaxy ? '#5a4bb0' : '#9678e6' });
  for (const [x, y, r, c] of [[160, 180, 120, '#ffb3d9'], [1420, 220, 150, '#a8e6ff'], [300, 900, 90, '#a8e6ff'], [1300, 920, 110, '#ffb3d9'], [800, 120, 70, '#fff2a8'], [620, 1000, 60, '#ffffff'], [1050, 60, 50, '#ffffff']])
    b += el('circle', { cx: x, cy: y, r, fill: c, 'fill-opacity': 0.35 }) + el('circle', { cx: x - r * 0.35, cy: y - r * 0.35, r: r * 0.22, fill: WHITE, 'fill-opacity': 0.6 });
  if (galaxy) for (const [x, y, r] of [[420, 300, 18], [1120, 380, 22], [980, 760, 16], [240, 640, 14], [1500, 640, 18]]) b += el('path', { d: star(x, y, r, 4, 0.3), fill: WHITE, 'fill-opacity': 0.85 });
  const dots = doc.id('t');
  doc.def(el('pattern', { id: dots, width: 70, height: 70, patternUnits: 'userSpaceOnUse' }, el('circle', { cx: 18, cy: 18, r: 7, fill: WHITE, 'fill-opacity': 0.18 }) + el('circle', { cx: 52, cy: 52, r: 5, fill: WHITE, 'fill-opacity': 0.12 })));
  b += sceneTable({ rim: gloss(doc, '#ffb3d9'), outerEdge: '#d77fb0', trim: { stroke: WHITE, 'stroke-width': 10, 'stroke-opacity': 0.35 }, felt: gloss(doc, galaxy ? '#7a68e0' : '#6fd0c2'), feltOverlay: 'url(#' + dots + ')' });
  return b;
}

export default {
  id: 'bubble-bounce',
  label: 'Bubble Bounce',
  tokens: { '--felt-1': '#c9f2e6', '--felt-2': '#a6e3d2', '--felt-3': '#7cc8b6', '--rim-1': '#8f7cf0', '--rim-2': '#ff9bd2', '--card-face': '#ffffff', '--card-red': '#c2185b', '--card-black': '#2a2340' },
  look,
  chipColors: { chip_pink: '#ff7cc3', chip_blue: '#5ab8ff', chip_black: '#5b4a7a' },
  cardBack, cardFace, felt, scene,
};
