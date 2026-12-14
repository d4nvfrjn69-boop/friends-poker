// Avatar identity + approved-style check (Dan, Dec 13 2026). The Style switcher loads avatars from style paths
// (e.g. /styles/toon-ink/avatar-hana.png), so a src regex on the old file name (/char_hana/) no longer proves which
// character is shown. The seat avatar now exposes the character id (data-char, client/src/ui/bits.tsx) from the same
// state that picks the image. A seat passes only when:
//   1. data-char is exactly the expected character id, AND
//   2. the img src is exactly the manifest's avatars.<expected char> file of the ACTIVE style, AND
//   3. the manifest itself passes the app's fail-closed validation, and the active style is one of its listed styles.
// Anything missing or of the wrong type is a failure (fails closed). Pure function, unit-tested in
// tests/unit/avatar-art-check.test.ts.
import { validateStyleManifest } from '../shared/style-manifest.ts';

export interface AvatarSeen {
  /** data-char on the seat's .ava (null when absent) */
  char: unknown;
  /** src attribute of the seat's .ava img (null when absent) */
  src: unknown;
  /** document.documentElement.dataset.style (null when absent) */
  activeStyle: unknown;
}

/** Path of a src: absolute URLs give their pathname; query/hash dropped. Non-strings give null. */
export function srcPath(src: unknown): string | null {
  if (typeof src !== 'string' || src.length === 0) return null;
  try {
    const u = new URL(src, 'http://local.invalid/');
    return u.pathname;
  } catch {
    return null;
  }
}

/** [] when the avatar is the expected character drawn from the active approved style's manifest slot; else the problems. */
export function avatarArtProblems(seen: AvatarSeen, expectedChar: string, manifest: unknown, exists: (path: string) => boolean): string[] {
  const out: string[] = [];
  if (typeof expectedChar !== 'string' || !/^char_[a-z0-9_]+$/.test(expectedChar)) return ['expected character id is missing or malformed'];
  if (typeof seen?.char !== 'string' || seen.char !== expectedChar) out.push(`data-char is ${JSON.stringify(seen?.char)}, expected "${expectedChar}"`);
  const check = validateStyleManifest(manifest, exists);
  if (!check.ok) {
    out.push('style manifest rejected: ' + check.errors.join('; '));
    return out;
  }
  const m = check.manifest;
  if (typeof seen.activeStyle !== 'string' || seen.activeStyle.length === 0) {
    out.push('active style is missing');
    return out;
  }
  const style = m.styles.find((s) => s.id === seen.activeStyle);
  if (!style) {
    out.push(`active style ${JSON.stringify(seen.activeStyle)} is not an approved style in the manifest`);
    return out;
  }
  const want = style.assets.avatars[expectedChar];
  if (typeof want !== 'string') {
    out.push(`style ${style.id} has no avatars.${expectedChar} slot`);
    return out;
  }
  const got = srcPath(seen.src);
  if (got === null) out.push(`avatar src is missing or not a string (${JSON.stringify(seen.src)})`);
  else if (got !== want) {
    const listed = m.styles.some((s) => s.assets.avatars[expectedChar] === got);
    out.push(`avatar src ${got} is not ${want} (style ${style.id}, ${expectedChar})${listed ? '' : '; not listed for this character in any approved style'}`);
  }
  return out;
}
