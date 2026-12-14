// Avatar identity + approved-style check: positive cases for every approved style, and the negative cases that must
// fail closed (a path not in the manifest, another style's file, another character's file, the old /art path, a
// missing data-char, a missing active style, an unapproved style, a rejected manifest).
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { avatarArtProblems, srcPath } from '../avatar-art-check.ts';

const ROOT = join(import.meta.dirname, '../..');
const manifest = () => JSON.parse(readFileSync(join(ROOT, 'client/public/styles/manifest.json'), 'utf8'));
const onDisk = (p: string) => existsSync(join(ROOT, 'client/public', p));
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

describe('avatar identity + approved style check', () => {
  it('passes for char_hana in every approved style, with a relative or absolute src', () => {
    const m = manifest();
    expect(m.styles.length).toBeGreaterThanOrEqual(1);
    for (const s of m.styles) {
      const src = s.assets.avatars.char_hana as string;
      expect(avatarArtProblems({ char: 'char_hana', src, activeStyle: s.id }, 'char_hana', m, onDisk)).toEqual([]);
      expect(avatarArtProblems({ char: 'char_hana', src: 'http://127.0.0.1:1234' + src, activeStyle: s.id }, 'char_hana', m, onDisk)).toEqual([]);
    }
  });

  it('fails closed on a path that is not in the manifest (unapproved art)', () => {
    const m = manifest();
    const id = m.styles[0].id;
    for (const bad of ['/styles/' + id + '/avatar-unapproved.png', '/uploads/avatar-hana.png', '/styles/other-style/avatar-hana.png', 'data:image/png;base64,AAAA'])
      expect(avatarArtProblems({ char: 'char_hana', src: bad, activeStyle: id }, 'char_hana', m, onDisk).length, bad).toBeGreaterThan(0);
  });

  it('fails closed on the old /art avatar path, another style\'s file, or another character\'s file', () => {
    const m = manifest();
    const a = m.styles[0], b = m.styles[1];
    expect(avatarArtProblems({ char: 'char_hana', src: '/art/final/char_hana.webp', activeStyle: a.id }, 'char_hana', m, onDisk).length).toBeGreaterThan(0);
    expect(avatarArtProblems({ char: 'char_hana', src: b.assets.avatars.char_hana, activeStyle: a.id }, 'char_hana', m, onDisk).length).toBeGreaterThan(0);
    expect(avatarArtProblems({ char: 'char_hana', src: a.assets.avatars.char_maya, activeStyle: a.id }, 'char_hana', m, onDisk).length).toBeGreaterThan(0);
  });

  it('fails closed when the character id is missing or different, even if the src is right', () => {
    const m = manifest();
    const a = m.styles[0];
    for (const c of [null, undefined, '', 'char_maya', 'hana'])
      expect(avatarArtProblems({ char: c, src: a.assets.avatars.char_hana, activeStyle: a.id }, 'char_hana', m, onDisk).length, String(c)).toBeGreaterThan(0);
  });

  it('fails closed when the src, the active style, the expected id or the manifest is missing or wrong', () => {
    const m = manifest();
    const a = m.styles[0];
    const ok = { char: 'char_hana', src: a.assets.avatars.char_hana, activeStyle: a.id };
    for (const src of [null, undefined, '', 7]) expect(avatarArtProblems({ ...ok, src }, 'char_hana', m, onDisk).length).toBeGreaterThan(0);
    for (const st of [null, undefined, '', 'classic', 'not-a-style']) expect(avatarArtProblems({ ...ok, activeStyle: st }, 'char_hana', m, onDisk).length, String(st)).toBeGreaterThan(0);
    for (const ex of ['', 'hana', 5 as unknown as string]) expect(avatarArtProblems(ok, ex, m, onDisk).length).toBeGreaterThan(0);
    for (const bad of [null, undefined, {}, 'x']) expect(avatarArtProblems(ok, 'char_hana', bad, onDisk).length).toBeGreaterThan(0);
    const broken = clone(m);
    broken.styles[0].assets.avatars.char_hana = '/styles/' + a.id + '/missing-file.png';
    expect(avatarArtProblems(ok, 'char_hana', broken, onDisk).length).toBeGreaterThan(0);
    expect(avatarArtProblems(ok, 'char_hana', m, undefined as unknown as (p: string) => boolean).length).toBeGreaterThan(0);
  });

  it('srcPath gives the path of relative and absolute srcs and null otherwise', () => {
    expect(srcPath('/styles/toon-ink/avatar-hana.png')).toBe('/styles/toon-ink/avatar-hana.png');
    expect(srcPath('http://127.0.0.1:1/styles/toon-ink/avatar-hana.png?v=2')).toBe('/styles/toon-ink/avatar-hana.png');
    for (const bad of [null, undefined, '', 3]) expect(srcPath(bad)).toBeNull();
  });
});
