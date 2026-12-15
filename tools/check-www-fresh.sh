#!/usr/bin/env bash
# Fails loudly when the built client www/ is stale (suites4, Dec 14 2026: e2e served a www/ built at 17:35 PST,
# before the security commit at 17:57 PST, and friends-4-verify-history failed with seedFormat).
# Fresh means: www/assets has exactly one JS bundle, its mtime is after HEAD's commit time,
# it contains cardCommitMismatch (the per-card commitment check) and does not contain seedFormat (the old seed check).
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
fail() { echo "WWW STALE: $*" >&2; exit 1; }
mapfile -t js < <(ls www/assets/*.js 2>/dev/null || true)
[ "${#js[@]}" -eq 1 ] || fail "expected exactly 1 JS bundle in www/assets, found ${#js[@]}; run npx vite build"
b="${js[0]}"
bm=$(stat -c %Y "$b"); hc=$(git log -1 --format=%ct)
[ "$bm" -gt "$hc" ] || fail "$b was built $(date -d @"$bm" +%T), not after HEAD $(git rev-parse --short HEAD) committed $(date -d @"$hc" +%T); run npx vite build"
grep -q cardCommitMismatch "$b" || fail "$b does not contain cardCommitMismatch"
if grep -q seedFormat "$b"; then fail "$b still contains seedFormat (old seed check)"; fi
echo "WWW FRESH: $b built $(date -d @"$bm" +%T) after HEAD $(git rev-parse --short HEAD) committed $(date -d @"$hc" +%T); cardCommitMismatch present, seedFormat absent"
