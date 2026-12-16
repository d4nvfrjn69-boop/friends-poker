#!/usr/bin/env node
// Writes every style's SVG art + the asset paths in client/public/styles/manifest.json. Deterministic.
// Usage: node tools/style-art/build.mjs [--check]   (--check: write nothing, exit 1 if any file would change)
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Doc } from './lib/svg.mjs';
import { seatedFigure, backFigure } from './lib/figure.mjs';
import { chip, chipsStack, award } from './lib/props.mjs';
import { CHARACTERS, AWARDS, SIZE, OUT_DIR, URL_BASE, MAX_SVG_BYTES } from './config.mjs';
import { STYLES, check } from './registry.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** All files for one style: [{ name, svg, group, key }]. Pure (no disk). */
export function renderStyle(st) {
  const files = [];
  const add = (name, group, key, make) => { const doc = new Doc('a'); files.push({ name, group, key, svg: make(doc) }); };
  for (const ch of CHARACTERS) add(ch.file + '.svg', 'avatars', ch.key, (d) => d.render(...SIZE.avatar, seatedFigure(d, st.look, ch)));
  add('player_back.svg', 'cards', 'playerBack', (d) => d.render(...SIZE.playerBack, backFigure(d, st.look)));
  add('cardback.svg', 'cards', 'back', (d) => d.render(...SIZE.cardBack, st.cardBack(d)));
  add('card_face.svg', 'cards', 'face', (d) => d.render(...SIZE.cardFace, st.cardFace(d)));
  for (const [k, col] of Object.entries(st.chipColors)) add(k + '.svg', 'chips', k, (d) => d.render(...SIZE.chip, chip(d, st.look, col)));
  add('chips_stack.svg', 'chips', 'chips_stack', (d) => d.render(...SIZE.chipsStack, chipsStack(d, st.look, [st.chipColors.chip_pink, st.chipColors.chip_blue, st.chipColors.chip_black])));
  add('felt.svg', 'table', 'felt', (d) => d.render(...SIZE.felt, st.felt(d)));
  add('scene.svg', 'table', 'scene', (d) => d.render(...SIZE.scene, st.scene(d, false)));
  add('scene_galaxy.svg', 'table', 'sceneGalaxy', (d) => d.render(...SIZE.scene, st.scene(d, true)));
  for (const [k, a] of Object.entries(AWARDS)) add(k + '.svg', 'awards', k, (d) => d.render(...SIZE.award, award(d, st.look, a)));
  for (const f of files) if (Buffer.byteLength(f.svg) > MAX_SVG_BYTES) throw new Error(st.id + '/' + f.name + ' is ' + Buffer.byteLength(f.svg) + ' bytes (max ' + MAX_SVG_BYTES + ')');
  return files;
}

export function buildManifest(prev, rendered) {
  const m = { schema: 1, todo: 'Final cartoon art (Dec 15 2026): every slot of every style is vector SVG drawn in code by tools/style-art (one folder per style). Card faces are drawn by the app (real rank text) and styled per style in client/src/styles/<id>/style.css over cards.face. Regenerate: node tools/style-art/build.mjs.' };
  m.defaultStyle = rendered[0].st.id;
  m.required = { table: ['felt', 'scene', 'sceneGalaxy'], cards: ['back', 'playerBack', 'face'], chips: ['chip_pink', 'chip_blue', 'chip_black', 'chips_stack'], avatars: CHARACTERS.map((c) => c.key), awards: Object.keys(AWARDS) };
  m.styles = rendered.map(({ st, files }) => {
    const assets = { table: {}, cards: {}, chips: {}, avatars: {}, awards: {} };
    for (const f of files) assets[f.group][f.key] = URL_BASE + '/' + st.id + '/' + f.name;
    return { id: st.id, kind: 'cartoon', tokens: st.tokens, assets };
  });
  void prev;
  return JSON.stringify(m, null, 2) + '\n';
}

export function buildAll() {
  const rendered = check(STYLES).map((st) => ({ st, files: renderStyle(st) }));
  const out = [];
  for (const { st, files } of rendered) for (const f of files) out.push([join(OUT_DIR, st.id, f.name), f.svg]);
  const mp = join(OUT_DIR, 'manifest.json');
  out.push([mp, buildManifest(null, rendered)]);
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const checkOnly = process.argv.includes('--check');
  let changed = 0;
  for (const [rel, text] of buildAll()) {
    const p = join(ROOT, rel);
    const same = existsSync(p) && readFileSync(p, 'utf8') === text;
    if (same) continue;
    changed++;
    if (checkOnly) { console.error('would change: ' + rel); continue; }
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, text);
  }
  console.log((checkOnly ? 'check: ' : 'wrote: ') + changed + ' file(s) ' + (checkOnly ? 'out of date' : 'changed'));
  if (checkOnly && changed) process.exit(1);
}
