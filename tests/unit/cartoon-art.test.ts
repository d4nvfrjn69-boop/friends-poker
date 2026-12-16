// Checklist #30/#31/#34 + Paul QA 4183605 row 21: each cartoon style has its OWN art for every slot (table, felt, chips,
// awards, avatars, card back, card face, player back), drawn as vector SVG in code by tools/style-art (no raster, no trace).
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { art, setStyleArt } from '../../client/src/ui/art.ts';

const ROOT = new URL('../../', import.meta.url).pathname;
const STYLES = ['toon-ink', 'bubble-bounce', 'sticker-comic'];
const manifest = () => JSON.parse(readFileSync(join(ROOT, 'client/public/styles/manifest.json'), 'utf8'));
const file = (p: string) => readFileSync(join(ROOT, 'client/public', p));
const md5 = (b: Buffer) => createHash('md5').update(b).digest('hex');
const gen = (m: string): Promise<any> => import(/* @vite-ignore */ join(ROOT, 'tools/style-art', m));

describe('cartoon style art', () => {
  it('lists the three cartoon styles, none of them a placeholder', () => {
    const m = manifest();
    expect(m.styles.map((s: any) => s.id)).toEqual(STYLES);
    for (const s of m.styles) expect(s.placeholder, s.id).toBeUndefined();
  });

  it('every slot of every style is its own SVG file, different from the same slot in the other styles', () => {
    const m = manifest();
    const same: string[] = [];
    for (const g of Object.keys(m.required)) for (const k of m.required[g]) {
      const paths = m.styles.map((s: any) => s.assets[g][k] as string);
      for (const p of paths) expect(p, g + '.' + k).toMatch(/^\/styles\/[a-z-]+\/[A-Za-z0-9_-]+\.svg$/);
      if (new Set(paths.map((p: string) => md5(file(p)))).size !== STYLES.length) same.push(g + '.' + k);
    }
    expect(same).toEqual([]);
  });

  it('the SVGs are pure vector drawn in code: no embedded or linked image, no outside link, small enough for phones', async () => {
    const { MAX_SVG_BYTES } = await gen('config.mjs');
    const bad: string[] = [];
    for (const s of STYLES) for (const f of readdirSync(join(ROOT, 'client/public/styles', s))) {
      const p = '/styles/' + s + '/' + f;
      if (!f.endsWith('.svg')) { bad.push(p + ' is not SVG'); continue; }
      const t = file(p).toString('utf8');
      if (!t.startsWith('<svg xmlns="http://www.w3.org/2000/svg"') || !t.trimEnd().endsWith('</svg>')) bad.push(p + ' is not a whole SVG');
      if (/<image|<foreignObject|data:|https?:\/\/(?!www\.w3\.org\/2000\/svg)|href=|<script|@import/i.test(t)) bad.push(p + ' embeds or links something');
      if (t.length > MAX_SVG_BYTES) bad.push(p + ' is ' + t.length + ' bytes');
    }
    expect(bad).toEqual([]);
  });

  it('the committed SVGs and manifest are exactly what tools/style-art generates (no hand edits, no drift)', async () => {
    const { buildAll } = await gen('build.mjs');
    const drift: string[] = [];
    for (const [rel, text] of buildAll() as [string, string][]) if (!existsSync(join(ROOT, rel)) || readFileSync(join(ROOT, rel), 'utf8') !== text) drift.push(rel);
    expect(drift).toEqual([]);
  });

  it('the generator never reads the old photo art (the player back is drawn fresh, not traced or filtered)', () => {
    const dir = join(ROOT, 'tools/style-art');
    const all: string[] = [];
    const walk = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.mjs') && all.push(readFileSync(join(d, e.name), 'utf8')); };
    walk(dir);
    for (const src of all) expect(src).not.toMatch(/art-src|\.webp|\.png|\.jpe?g|from ['"]sharp|\bPIL\b|potrace/);
    // only build.mjs touches the disk (to write and compare its own output); the drawing code reads nothing
    const drawing = all.filter((s) => !s.includes('Writes every style'));
    expect(drawing.length).toBeGreaterThanOrEqual(7);
    for (const src of drawing) expect(src).not.toMatch(/node:fs|readFile|fetch\(/);
  });

  it('the registry refuses a style that misses part of the interface', async () => {
    const { check, STYLES: list } = await gen('registry.mjs');
    expect(check(list).length).toBe(3);
    const broken = { ...list[0], id: 'x-broken', cardBack: undefined };
    expect(() => check([broken])).toThrow(/cardBack/);
    expect(() => check([{ ...list[0], look: { ...list[0].look, eye: null } }])).toThrow(/eye/);
    expect(() => check([list[0], list[0]])).toThrow(/twice/);
  });

  it('with a style loaded, card faces never come from image art (the app draws them, styled per style)', () => {
    setStyleArt({ char_hana: '/styles/toon-ink/avatar-hana.svg' });
    expect(art('card_As')).toBe('');
    expect(art('char_hana')).toBe('/styles/toon-ink/avatar-hana.svg');
    for (const s of STYLES) {
      const css = readFileSync(join(ROOT, 'client/src/styles', s, 'style.css'), 'utf8');
      expect(css, s).toContain(":root[data-style='" + s + "'] .card.face > .card-lift");
      expect(css, s).toContain(":root[data-style='" + s + "'] .seat > .bust::before");
      expect(css, s).not.toMatch(/font-size/); // looks only: never resizes a rank or text a check reads
    }
    setStyleArt({});
  });

  it('phone table colours and page background follow the chosen style', () => {
    const table = readFileSync(join(ROOT, 'client/src/ui/Table.tsx'), 'utf8');
    for (const t of ['--felt-1', '--felt-2', '--felt-3', '--rim-1', '--rim-2']) expect(table).toContain(`var(${t},`);
    const css = readFileSync(join(ROOT, 'client/src/app.css'), 'utf8');
    for (const s of STYLES) expect(css).toContain(`:root[data-style='${s}'] .table-screen.portrait`);
    for (const s of manifest().styles) expect(s.tokens['--felt-1'], s.id).toBeTruthy();
  });
});
