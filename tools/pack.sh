#!/usr/bin/env bash
# Builds the release tarball from committed files only (git archive), minus superseded/, then runs the pack check.
set -euo pipefail
out="$1"; name="friends-poker"
git archive --format=tar --prefix="$name/" HEAD -- . ':(exclude)superseded' | gzip -9 > "$out"
node tools/check-pack.mjs "$out"
