// The style registry: every cartoon style, in switcher order (first = default). A style is a folder under styles/
// exporting a StyleArt object. check() fails loudly when a style misses part of the interface.
import toonInk from './styles/toon-ink/index.mjs';
import bubbleBounce from './styles/bubble-bounce/index.mjs';
import stickerComic from './styles/sticker-comic/index.mjs';

export const STYLES = [toonInk, bubbleBounce, stickerComic];

/** StyleArt = { id, label, tokens, chipColors, look, cardBack(doc), cardFace(doc), felt(doc), scene(doc, galaxy) }.
 *  look = { outline(base), paint(doc, base), shadow(doc, base), eye, brow, mouth, wrap, headScale, chipEdge, chipCenter,
 *           stackStripe, awardMark, ribbon[2], hero{ jacket, collar, skin, details, hair } } (+ optional cheeks, recolor, badge). */
const LOOK_FNS = ['outline', 'paint', 'shadow', 'eye', 'brow', 'mouth', 'wrap', 'chipEdge', 'chipCenter', 'stackStripe', 'awardMark'];
const STYLE_FNS = ['cardBack', 'cardFace', 'felt', 'scene'];
export function check(styles = STYLES) {
  const errs = [];
  const ids = new Set();
  for (const s of styles) {
    if (!s || typeof s.id !== 'string' || !/^[a-z][a-z0-9-]{1,31}$/.test(s.id)) { errs.push('bad style id'); continue; }
    if (ids.has(s.id)) errs.push(s.id + ' listed twice');
    ids.add(s.id);
    for (const f of STYLE_FNS) if (typeof s[f] !== 'function') errs.push(s.id + ' has no ' + f + '()');
    for (const f of LOOK_FNS) if (typeof s.look?.[f] !== 'function') errs.push(s.id + ' look has no ' + f + '()');
    if (!Array.isArray(s.look?.ribbon) || s.look.ribbon.length !== 2) errs.push(s.id + ' look.ribbon must be 2 colours');
    for (const k of ['jacket', 'collar', 'skin']) if (typeof s.look?.hero?.[k] !== 'string') errs.push(s.id + ' hero.' + k + ' missing');
    for (const k of ['details', 'hair']) if (typeof s.look?.hero?.[k] !== 'function') errs.push(s.id + ' hero.' + k + '() missing');
    for (const k of ['chip_pink', 'chip_blue', 'chip_black']) if (typeof s.chipColors?.[k] !== 'string') errs.push(s.id + ' chipColors.' + k + ' missing');
    if (!s.tokens || typeof s.tokens !== 'object') errs.push(s.id + ' has no tokens');
  }
  if (errs.length) throw new Error('style registry: ' + errs.join('; '));
  return styles;
}
