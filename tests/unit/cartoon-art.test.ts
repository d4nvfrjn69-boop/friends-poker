// Checklist #30/#31: each cartoon style has its own table, felt, chips, awards and player-back art (not copies of one set).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const STYLES = ['sticker-comic', 'bubble-bounce', 'toon-ink'];
const SLOTS = ['bg_felt_neon.webp', 'bg_felt_galaxy.webp', 'felt_galaxy.webp', 'chip_pink.webp', 'chip_black.webp', 'chip_blue.webp', 'chips_stack.webp',
  'award_first_small.webp', 'award_first_trophy.webp', 'award_second_badge.webp', 'award_second_small.webp', 'award_third_badge.webp', 'award_third_small.webp', 'player_back.webp'];
const md5 = (p: string) => createHash('md5').update(readFileSync(new URL('../../client/public/styles/' + p, import.meta.url))).digest('hex');

describe('cartoon style art', () => {
  it('table, felt, chips, awards and player back differ between the three styles', () => {
    const same: string[] = [];
    for (const slot of SLOTS) {
      const h = STYLES.map((s) => md5(s + '/' + slot));
      if (new Set(h).size !== STYLES.length) same.push(slot);
    }
    expect(same).toEqual([]);
  });
  it('phone table colours and page background follow the chosen style', () => {
    const table = readFileSync(new URL('../../client/src/ui/Table.tsx', import.meta.url), 'utf8');
    for (const t of ['--felt-1', '--felt-2', '--felt-3', '--rim-1', '--rim-2']) expect(table).toContain(`var(${t},`);
    const css = readFileSync(new URL('../../client/src/app.css', import.meta.url), 'utf8');
    for (const s of STYLES) expect(css).toContain(`:root[data-style='${s}'] .table-screen.portrait`);
    const manifest = JSON.parse(readFileSync(new URL('../../client/public/styles/manifest.json', import.meta.url), 'utf8'));
    for (const s of manifest.styles) expect(s.tokens['--felt-1'], s.id).toBeTruthy();
  });
});
