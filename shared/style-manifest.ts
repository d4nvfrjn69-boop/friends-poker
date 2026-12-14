// Style switcher manifest (/styles/manifest.json). Validation FAILS CLOSED: any problem (bad shape, a non-cartoon
// style, "classic", a missing required slot, a bad path, or an asset file that does not exist) rejects the WHOLE manifest,
// and the app then offers no switcher and keeps the art it already has. Cartoon/anime styles only (Woody, Dec 10 10:26 AM).

export const STYLE_GROUPS = ['table', 'cards', 'chips', 'avatars', 'awards'] as const;
export type StyleGroup = (typeof STYLE_GROUPS)[number];

export interface StyleDef {
  id: string;
  kind: 'cartoon';
  placeholder?: boolean;
  tokens: Record<string, string>;
  assets: Record<StyleGroup, Record<string, string>>;
}
export interface StyleManifest {
  schema: 1;
  defaultStyle: string;
  required: Record<StyleGroup, string[]>;
  styles: StyleDef[];
}
export type StyleCheck = { ok: true; manifest: StyleManifest } | { ok: false; errors: string[] };

const ID_RE = /^[a-z][a-z0-9-]{1,31}$/;
const PATH_RE = /^\/styles\/[a-z0-9-]+\/[A-Za-z0-9_.-]+\.(webp|png|svg)$/;
const TOKEN_RE = /^--[a-z0-9-]+$/;
const COLOR_RE = /^#[0-9a-fA-F]{3,8}$|^rgba?\([0-9.,\s%]+\)$/;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** exists(path) tells whether the asset file is present (build: on disk; tests: a fake set). Missing checker = fail. */
export function validateStyleManifest(raw: unknown, exists: (path: string) => boolean): StyleCheck {
  const errors: string[] = [];
  if (typeof exists !== 'function') return { ok: false, errors: ['no asset checker'] };
  if (!isObj(raw)) return { ok: false, errors: ['manifest is not an object'] };
  if (raw.schema !== 1) errors.push('schema must be 1');
  const required = raw.required;
  if (!isObj(required)) errors.push('required slots missing');
  else
    for (const g of STYLE_GROUPS) {
      const list = required[g];
      if (!Array.isArray(list) || list.length === 0 || !list.every((k) => typeof k === 'string' && k.length > 0)) errors.push(`required.${g} must be a non-empty list`);
    }
  const styles = raw.styles;
  if (!Array.isArray(styles) || styles.length === 0) errors.push('styles must be a non-empty list');
  const ids = new Set<string>();
  if (Array.isArray(styles))
    styles.forEach((s, i) => {
      if (!isObj(s)) return void errors.push(`styles[${i}] is not an object`);
      const id = s.id;
      if (typeof id !== 'string' || !ID_RE.test(id)) errors.push(`styles[${i}] has a bad id`);
      else {
        if (id === 'classic' || s.kind !== 'cartoon') errors.push(`style ${id} is not a cartoon style`);
        if (ids.has(id)) errors.push(`style ${id} is listed twice`);
        ids.add(id);
      }
      if (s.tokens !== undefined) {
        if (!isObj(s.tokens)) errors.push(`style ${id} tokens must be an object`);
        else for (const [k, val] of Object.entries(s.tokens)) if (!TOKEN_RE.test(k) || typeof val !== 'string' || !COLOR_RE.test(val)) errors.push(`style ${id} token ${k} is not a color token`);
      }
      if (!isObj(s.assets)) return void errors.push(`style ${id} has no assets`);
      for (const g of STYLE_GROUPS) {
        const group = s.assets[g];
        if (!isObj(group)) {
          errors.push(`style ${id} is missing ${g}`);
          continue;
        }
        const need = isObj(required) && Array.isArray(required[g]) ? (required[g] as unknown[]) : [];
        for (const k of need) if (typeof k === 'string' && !(k in group)) errors.push(`style ${id} is missing ${g}.${k}`);
        for (const [k, p] of Object.entries(group)) {
          if (typeof p !== 'string' || !PATH_RE.test(p) || p.includes('..')) {
            errors.push(`style ${id} ${g}.${k} has a bad path`);
            continue;
          }
          let present = false;
          try {
            present = exists(p) === true;
          } catch {
            present = false;
          }
          if (!present) errors.push(`style ${id} ${g}.${k} asset file is missing`);
        }
      }
    });
  if (typeof raw.defaultStyle !== 'string' || !ids.has(raw.defaultStyle)) errors.push('defaultStyle is not one of the styles');
  else if (Array.isArray(styles) && isObj(styles[0]) && styles[0].id !== raw.defaultStyle) errors.push('defaultStyle must be the first cartoon style');
  if (errors.length) return { ok: false, errors };
  return { ok: true, manifest: raw as unknown as StyleManifest };
}

/** Flat art-key -> URL map for one style, in the keys the app already uses (ui/art.ts). */
export function styleArtMap(style: StyleDef): Record<string, string> {
  const m: Record<string, string> = {};
  for (const [k, v] of Object.entries(style.assets.avatars)) m[k] = v;
  for (const [k, v] of Object.entries(style.assets.chips)) m[k] = v;
  for (const [k, v] of Object.entries(style.assets.awards)) m[k] = v;
  for (const [k, v] of Object.entries(style.assets.cards)) {
    if (k === 'back') for (const b of ['cardback_neon', 'cardback_gold', 'cardback_star']) m[b] = v;
    else if (k === 'playerBack') m.player_back = v;
    else m['card_' + k] = v;
  }
  m.felt_galaxy = style.assets.table.felt;
  m.bg_felt_neon = style.assets.table.scene;
  m.bg_felt_galaxy = style.assets.table.sceneGalaxy;
  return m;
}

/** The saved choice, or the default when nothing (or an unknown/removed style) is saved. */
export function resolveStyle(manifest: StyleManifest, saved: unknown): string {
  if (typeof saved === 'string' && manifest.styles.some((s) => s.id === saved)) return saved;
  return manifest.defaultStyle;
}

export const styleKey = (playerId: unknown): string | null => (typeof playerId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(playerId) ? 'fp.style.' + playerId : null);
