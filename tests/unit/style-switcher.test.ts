// Style switcher (Woody, Dec 10): cartoon styles only, default = first cartoon style, saved per player, survives reopen.
// The manifest validation fails closed on a missing asset or any malformed manifest.
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { validateStyleManifest, resolveStyle, styleArtMap, styleKey } from '../../shared/style-manifest.ts';
import { S } from '../../shared/strings.ts';

const ROOT = join(import.meta.dirname, '../..');
const manifest = () => JSON.parse(readFileSync(join(ROOT, 'client/public/styles/manifest.json'), 'utf8'));
const onDisk = (p: string) => existsSync(join(ROOT, 'client/public', p));
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

describe('style manifest', () => {
  it('the shipped manifest is valid and every asset file exists', () => {
    const r = validateStyleManifest(manifest(), onDisk);
    expect(r.ok ? [] : r.errors).toEqual([]);
  });

  it('offers cartoon styles only: no classic, default is the first cartoon style', () => {
    const m = manifest();
    expect(m.styles.length).toBeGreaterThanOrEqual(1);
    for (const s of m.styles) expect(s.kind).toBe('cartoon');
    expect(m.styles.map((s: { id: string }) => s.id)).not.toContain('classic');
    expect(m.defaultStyle).toBe(m.styles[0].id);
    expect(resolveStyle(m, null)).toBe(m.styles[0].id);
    expect(resolveStyle(m, 'classic')).toBe(m.styles[0].id);
    expect(resolveStyle(m, 42)).toBe(m.styles[0].id);
  });

  it('fails closed when any asset file is missing', () => {
    const m = manifest();
    const victim = m.styles[1].assets.avatars.char_hana as string;
    const r = validateStyleManifest(m, (p) => p !== victim && onDisk(p));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(' ')).toContain('asset file is missing');
  });

  it('fails closed when a required slot is missing', () => {
    const m = clone(manifest());
    delete m.styles[0].assets.awards.award_first_trophy;
    const r = validateStyleManifest(m, onDisk);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(' ')).toContain('missing awards.award_first_trophy');
    const m2 = clone(manifest());
    delete m2.styles[2].assets.chips;
    expect(validateStyleManifest(m2, onDisk).ok).toBe(false);
  });

  it('fails closed on malformed input, a classic style, a bad path, or no asset checker', () => {
    for (const bad of [null, undefined, 7, 'x', [], {}]) expect(validateStyleManifest(bad, onDisk).ok).toBe(false);
    const c = clone(manifest());
    c.styles[0].id = 'classic';
    c.defaultStyle = 'classic';
    expect(validateStyleManifest(c, onDisk).ok).toBe(false);
    const k = clone(manifest());
    k.styles[1].kind = 'realistic';
    expect(validateStyleManifest(k, onDisk).ok).toBe(false);
    const p = clone(manifest());
    p.styles[0].assets.table.felt = '/styles/../secret.webp';
    expect(validateStyleManifest(p, () => true).ok).toBe(false);
    const d = clone(manifest());
    d.defaultStyle = d.styles[1].id;
    expect(validateStyleManifest(d, onDisk).ok).toBe(false);
    expect(validateStyleManifest(manifest(), undefined as unknown as (p: string) => boolean).ok).toBe(false);
  });

  it('maps every style to the art keys the table, cards, chips, avatars and awards already use', () => {
    const m = manifest();
    for (const s of m.styles) {
      const map = styleArtMap(s);
      for (const k of ['felt_galaxy', 'bg_felt_neon', 'cardback_neon', 'player_back', 'card_face', 'chip_pink', 'chips_stack', 'char_hana', 'award_first_trophy'])
        expect(map[k], `${s.id} ${k}`).toMatch(/^\/styles\//);
    }
  });
});

describe('style setting per player', () => {
  it('uses one storage key per player id and refuses a missing or odd id', () => {
    expect(styleKey('abc123')).toBe('fp.style.abc123');
    expect(styleKey('abc123')).not.toBe(styleKey('zzz999'));
    for (const bad of [undefined, null, '', 5, 'a b', '../x']) expect(styleKey(bad)).toBeNull();
  });

  it('a saved style is kept; an unknown saved value falls back to the default', () => {
    const m = manifest();
    const store = new Map<string, string>();
    store.set(styleKey('p1')!, m.styles[2].id);
    expect(resolveStyle(m, store.get(styleKey('p1')!))).toBe(m.styles[2].id);
    expect(resolveStyle(m, store.get(styleKey('p2')!) ?? null)).toBe(m.defaultStyle);
    store.set(styleKey('p1')!, 'gone-style');
    expect(resolveStyle(m, store.get(styleKey('p1')!))).toBe(m.defaultStyle);
  });

  it('every style has a name in shared/strings.ts and none is Classic', () => {
    for (const s of manifest().styles) expect(typeof S.styleNames[s.id]).toBe('string');
    expect(JSON.stringify(S.styleNames)).not.toMatch(/classic/i);
  });
});
