// Tiny SVG writer + colour helpers. Deterministic: ids come from a counter, numbers are rounded.
export const r1 = (n) => Math.round(n * 10) / 10;

export function hex(c) {
  const m = /^#([0-9a-f]{6})$/i.exec(c);
  if (!m) throw new Error('bad colour ' + c);
  const v = parseInt(m[1], 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
const toHex = (rgb) => '#' + rgb.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('');
/** f > 0 mixes towards white, f < 0 towards black (f in -1..1). */
export function tint(c, f) {
  const [r, g, b] = hex(c);
  const t = f >= 0 ? 255 : 0, k = Math.abs(f);
  return toHex([r + (t - r) * k, g + (t - g) * k, b + (t - b) * k]);
}
export function mix(a, b, k) {
  const x = hex(a), y = hex(b);
  return toHex(x.map((v, i) => v + (y[i] - v) * k));
}

/** Collects <defs> and hands out unique ids for one SVG file. */
export class Doc {
  constructor(prefix) { this.prefix = prefix; this.n = 0; this.defs = []; this.cache = new Map(); }
  id(k) { return this.prefix + k + (this.n++).toString(36); }
  def(s) { this.defs.push(s); }
  /** Same def text = same id (keeps files small). */
  once(key, make) {
    if (!this.cache.has(key)) { const id = this.id('d'); this.def(make(id)); this.cache.set(key, id); }
    return this.cache.get(key);
  }
  render(w, h, body, title) {
    const defs = this.defs.length ? '<defs>' + this.defs.join('') + '</defs>' : '';
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' +
      (title ? '<title>' + title + '</title>' : '') + defs + body + '</svg>\n';
  }
}

export const attrs = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== false).map(([k, v]) => ' ' + k + '="' + (typeof v === 'number' ? r1(v) : v) + '"').join('');
export const el = (tag, o = {}, inner = '') => '<' + tag + attrs(o) + (inner ? '>' + inner + '</' + tag + '>' : '/>');
