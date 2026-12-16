// Art lookup by item id from /art/manifest.json (built by tools/build-art-manifest.mjs).
import { useEffect, useState } from 'preact/hooks';

let manifest: Record<string, string> = {};
// Style switcher override (ui/style.ts): art key -> URL from the chosen cartoon style. Empty = no style loaded.
let styleArt: Record<string, string> = {};
let styleLoaded = false;
export function setStyleArt(map: Record<string, string>) {
  styleArt = map;
  styleLoaded = Object.keys(map).length > 0;
  waiters.forEach((f) => f()); // re-render every component that draws art
}
let loaded = false;
const waiters = new Set<() => void>();

export async function loadArt() {
  try {
    const r = await fetch('/art/manifest.json', { cache: 'no-cache' });
    if (r.ok) manifest = await r.json();
  } catch {}
  loaded = true;
  waiters.forEach((f) => f());
}

export function art(id: string | null | undefined): string {
  if (!id) return '';
  const o = styleArt[id];
  if (typeof o === 'string' && o.startsWith('/styles/')) return o;
  // A loaded cartoon style owns the card faces: the app draws them (real rank text, styled per style in client/src/styles/),
  // so the base image faces (/art/final/card_*.webp) must not show through in any style.
  if (styleLoaded && id.startsWith('card_')) return '';
  const u = manifest[id];
  return typeof u === 'string' && u.startsWith('/art/') ? u : '';
}

export function useArt() {
  const [, f] = useState(0);
  useEffect(() => {
    // always listen: the style switcher swaps art after the manifest has loaded
    const w = () => f((n) => n + 1);
    waiters.add(w);
    return () => void waiters.delete(w);
  }, []);
}

/** CSS variables for the viewer's equipped look (felt + card back), from the manifest. */
export function lookVars(felt: string, cardback: string): Record<string, string> {
  const v: Record<string, string> = {};
  const c = art(cardback);
  if (c) v['--cardback-image'] = `url("${c}")`;
  const f = art(felt);
  if (f) v['--felt-image'] = `url("${f}")`;
  const scene = art('bg_' + felt);
  if (scene) v['--scene-image'] = `url("${scene}")`;
  return v;
}
