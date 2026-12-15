#!/usr/bin/env bash
# Builds the release tarball from committed files only (git archive), minus the top-level superseded/, then runs the pack check.
# tests/e2e/superseded/friends.spec.ts IS packed (24 KB, still testIgnore'd) so the friends split coverage unit test runs in the unpack too.
# Usage: tools/pack.sh <out.tgz> [release-docs-dir]
# One source for the release docs: CHANGES.md and THIRD-PARTY.md live in the repo and are packed from HEAD. With a
# release-docs-dir, the packed copies are written there when missing, and must be byte-identical when present
# (Paul r1 S3: the pack held stale copies while only the docs folder was updated). Uncommitted edits to them fail the build.
set -euo pipefail
out="$1"; docs="${2:-}"; name="friends-poker"
DOCS=(CHANGES.md THIRD-PARTY.md)
for f in "${DOCS[@]}"; do
  if ! git diff --quiet HEAD -- "$f"; then echo "PACK FAIL: $f has uncommitted changes; commit it so the pack and the release docs match" >&2; exit 1; fi
done
# The served/e2e client must be built from the current HEAD (see tools/check-www-fresh.sh).
"$(dirname "$0")/check-www-fresh.sh"
git archive --format=tar --prefix="$name/" HEAD -- . ':(exclude)superseded' | gzip -9 > "$out"
node tools/check-pack.mjs "$out"
if [ -n "$docs" ]; then
  mkdir -p "$docs"
  for f in "${DOCS[@]}"; do
    tmp="$(mktemp)"
    tar -xzOf "$out" "$name/$f" > "$tmp"
    if [ -e "$docs/$f" ]; then
      if ! cmp -s "$tmp" "$docs/$f"; then rm -f "$tmp"; echo "PACK FAIL: $docs/$f differs from the packed $f (one source: edit the repo copy, commit, re-pack)" >&2; exit 1; fi
      rm -f "$tmp"
    else
      mv "$tmp" "$docs/$f"; chmod 644 "$docs/$f"
    fi
  done
  echo "DOCS MATCH: ${DOCS[*]} in $docs are byte-identical to the packed copies"
fi
