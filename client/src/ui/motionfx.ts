// Light effects that are not part of any card or seat: the deal's cyan trail echoes, the fold's particle dissolve and the
// pot-to-winner chips. Each is a fixed-position element on document.body that only exists while it animates (Web Animations,
// transform / opacity only, pointer-events none). The caller tracks the returned elements and animations and removes the
// elements when they finish or are snapped. Callers skip all of this under prefers-reduced-motion.
import { TRAIL_ECHOES, TRAIL_GAP_MS, DISSOLVE_MS, DISSOLVE_PARTICLES, DISSOLVE_RISE_PX, POT_CHIP_MS, POT_CHIPS, POT_CHIP_GAP_MS, POT_ARC_PX, TRAIL_PEAK_OPACITY, FOLD_SLIDE_MS, FOLD_SLIDE_PX } from './motion-config.ts';

export type Fx = { els: HTMLElement[]; anims: Animation[] };

function fixedBox(cls: string, r: { left: number; top: number; width: number; height: number }): HTMLElement {
  const e = document.createElement('div');
  e.className = cls;
  e.setAttribute('aria-hidden', 'true');
  Object.assign(e.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  document.body.appendChild(e);
  return e;
}

/** Small seeded random (same card key -> same particles), so a frame test sees the same picture every run. */
export function seeded(key: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/** Echoes of a flying card: same path, a little later, fainter, and gone by the time the card lands (`land` = landing offset). */
export function trailEchoes(el: HTMLElement, kf: Keyframe[], timing: KeyframeAnimationOptions, land: number): { el: HTMLElement; anim: Animation }[] {
  const r = el.getBoundingClientRect();
  const radius = getComputedStyle(el).borderRadius;
  const flight = kf.filter((k) => (k.offset as number) <= land + 1e-6);
  const out: { el: HTMLElement; anim: Animation }[] = [];
  for (let k = 1; k <= TRAIL_ECHOES; k++) {
    const e = fixedBox('card-trail', r);
    e.style.borderRadius = radius;
    const fade = TRAIL_PEAK_OPACITY / k;
    const frames = flight.map((f, i) => ({ transform: f.transform, offset: (f.offset as number) / land, opacity: i === 0 || i === flight.length - 1 ? 0 : fade }));
    const dur = (timing.duration as number) * land;
    out.push({ el: e, anim: e.animate(frames, { duration: dur, delay: ((timing.delay as number) ?? 0) + k * TRAIL_GAP_MS, easing: timing.easing, fill: 'both' }) });
  }
  return out;
}

/** A folded card breaks into glowing cyan particles that drift up and fade, inside and just around where the card was. */
export function dissolveAt(r: DOMRect | { left: number; top: number; width: number; height: number }, key: string): Fx {
  const rnd = seeded(key);
  const els: HTMLElement[] = [];
  const anims: Animation[] = [];
  const card = fixedBox('fold-ghost', r);
  els.push(card);
  anims.push(card.animate([{ opacity: 0.95, transform: 'scale(1)', filter: 'blur(0px)' }, { opacity: 0, transform: 'scale(1.06)', filter: 'blur(3px)' }], { duration: DISSOLVE_MS * 0.55, easing: 'ease-out', fill: 'both' }));
  for (let i = 0; i < DISSOLVE_PARTICLES; i++) {
    const size = 3 + Math.round(rnd() * 3);
    const x = r.left + rnd() * r.width, y = r.top + rnd() * r.height;
    const p = fixedBox('fold-particle', { left: x - size / 2, top: y - size / 2, width: size, height: size });
    els.push(p);
    const dx = (rnd() - 0.5) * r.width * 0.9, dy = -DISSOLVE_RISE_PX * (0.5 + rnd());
    anims.push(p.animate([
      { transform: 'translate(0px, 0px) scale(1)', opacity: 0 },
      { transform: `translate(${(dx * 0.25).toFixed(1)}px, ${(dy * 0.2).toFixed(1)}px) scale(1.2)`, opacity: 1, offset: 0.2 },
      { transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(0.2)`, opacity: 0 },
    ], { duration: DISSOLVE_MS, delay: Math.round(rnd() * 120), easing: 'ease-out', fill: 'both' }));
  }
  return { els, anims };
}

/** Chip discs slide on a small arc from the pot pill to a winner's stack, one after another. */
export function chipsTo(from: DOMRect, to: DOMRect, delay: number): Fx {
  const els: HTMLElement[] = [];
  const anims: Animation[] = [];
  const size = 18;
  const fx = from.left + from.width / 2, fy = from.top + from.height / 2;
  const tx = to.left + to.width / 2, ty = to.top + to.height / 2;
  for (let i = 0; i < POT_CHIPS; i++) {
    const c = fixedBox('pot-chip', { left: fx - size / 2, top: fy - size / 2, width: size, height: size });
    els.push(c);
    const dx = tx - fx, dy = ty - fy;
    anims.push(c.animate([
      { transform: 'translate(0px, 0px) scale(.8)', opacity: 0 },
      { transform: `translate(${(dx * 0.1).toFixed(1)}px, ${(dy * 0.1 - POT_ARC_PX * 0.3).toFixed(1)}px) scale(1)`, opacity: 1, offset: 0.12 },
      { transform: `translate(${(dx * 0.5).toFixed(1)}px, ${(dy * 0.5 - POT_ARC_PX).toFixed(1)}px) scale(1)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(.9)`, opacity: 1, offset: 0.92 },
      { transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(.6)`, opacity: 0 },
    ], { duration: POT_CHIP_MS, delay: delay + i * POT_CHIP_GAP_MS, easing: 'cubic-bezier(.3,.6,.35,1)', fill: 'both' }));
  }
  return { els, anims };
}

/** Simple fold (go-live): a copy of the folded card, where it was, fades out while it slides away. Transform and opacity only:
 *  no filter, box-shadow, blur or layout property animates. `toward` is the table centre, so the card slides toward the pot. */
export function foldAway(card: HTMLElement | undefined, r: DOMRect, toward: { x: number; y: number }): Fx {
  const e = card ? (card.cloneNode(true) as HTMLElement) : document.createElement('div');
  e.classList.add('fold-slide');
  e.setAttribute('aria-hidden', 'true');
  e.removeAttribute('data-ck');
  delete e.dataset.anim;
  e.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
  Object.assign(e.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', margin: '0', pointerEvents: 'none', zIndex: '65' });
  document.body.appendChild(e);
  const dx = toward.x - (r.left + r.width / 2), dy = toward.y - (r.top + r.height / 2);
  const len = Math.hypot(dx, dy) || 1;
  const tx = ((dx / len) * FOLD_SLIDE_PX).toFixed(1), ty = ((dy / len) * FOLD_SLIDE_PX).toFixed(1);
  const a = e.animate([
    { transform: 'translate(0px, 0px)', opacity: 1 },
    { transform: `translate(${tx}px, ${ty}px)`, opacity: 0 },
  ], { duration: FOLD_SLIDE_MS, easing: 'ease-in', fill: 'both' });
  return { els: [e], anims: [a] };
}
