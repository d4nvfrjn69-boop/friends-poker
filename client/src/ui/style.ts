// Style switcher (Woody, Dec 10): cartoon styles only, default = first cartoon style.
// The choice is saved in this browser's localStorage PER PLAYER (key fp.style.<playerId>): it is a look-only preference,
// it survives closing and reopening the app, and it needs no server/protocol change. Falls back to the default, never throws.
import { useEffect, useState } from 'preact/hooks';
import { resolveStyle, styleArtMap, styleKey, validateStyleManifest, type StyleManifest } from '../../../shared/style-manifest.ts';
import { setStyleArt } from './art.ts';

let manifest: StyleManifest | null = null;
let current: string | null = null;
let player: string | null = null;
let pending: string | null = null; // chosen before the player id was known
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

const read = (k: string | null) => {
  if (!k) return null;
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string | null, v: string) => {
  if (!k) return;
  try {
    localStorage.setItem(k, v);
  } catch {}
};

function apply() {
  if (!manifest) return;
  const style = manifest.styles.find((s) => s.id === current) ?? manifest.styles[0];
  const map = styleArtMap(style);
  setStyleArt(map);
  const root = document.documentElement;
  // per-style card face decoration, drawn under the app's own rank/suit text (client/src/styles/<id>/style.css)
  if (map.card_face) root.style.setProperty('--card-face-image', 'url("' + map.card_face + '")');
  else root.style.removeProperty('--card-face-image');
  for (const s of manifest.styles) for (const k of Object.keys(s.tokens ?? {})) root.style.removeProperty(k);
  for (const [k, v] of Object.entries(style.tokens ?? {})) root.style.setProperty(k, v);
  root.dataset.style = style.id;
  current = style.id;
  notify();
}

export async function loadStyles() {
  try {
    const r = await fetch('/styles/manifest.json', { cache: 'no-cache' });
    if (!r.ok) return;
    const raw = await r.json();
    const paths = new Set<string>();
    for (const s of Array.isArray(raw?.styles) ? raw.styles : [])
      for (const g of Object.values(s?.assets ?? {})) for (const p of Object.values((g ?? {}) as Record<string, unknown>)) if (typeof p === 'string') paths.add(p);
    const present = new Set<string>();
    await Promise.all(
      [...paths].map(async (p) => {
        try {
          const h = await fetch(p, { method: 'HEAD', cache: 'no-cache' });
          if (h.ok) present.add(p);
        } catch {}
      }),
    );
    const check = validateStyleManifest(raw, (p) => present.has(p));
    if (!check.ok) {
      console.warn('style manifest rejected:', check.errors.length);
      return; // fail closed: no switcher, current art stays
    }
    manifest = check.manifest;
    current = resolveStyle(manifest, pending ?? read(styleKey(player)));
    apply();
  } catch {}
}

/** Called when the signed-in player is known: load that player's saved style. */
export function setStylePlayer(playerId: unknown) {
  const key = styleKey(playerId);
  const id = key ? (playerId as string) : null;
  if (id === player) return;
  player = id;
  if (!manifest) return;
  if (pending && key) {
    write(key, pending);
    pending = null;
  }
  current = resolveStyle(manifest, read(key));
  apply();
}

export function chooseStyle(id: string) {
  if (!manifest || !manifest.styles.some((s) => s.id === id)) return;
  const key = styleKey(player);
  if (key) write(key, id);
  else pending = id;
  current = id;
  apply();
}

export function useStyles() {
  const [, f] = useState(0);
  useEffect(() => {
    const w = () => f((n) => n + 1);
    listeners.add(w);
    return () => void listeners.delete(w);
  }, []);
  return { styles: manifest?.styles.map((s) => s.id) ?? [], current: manifest ? current : null };
}
