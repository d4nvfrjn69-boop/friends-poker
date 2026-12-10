#!/usr/bin/env bash
# Standalone e2e run (one spec or the full suite) with the clock watcher on, so a failure can be checked against the freeze rule.
# usage: tools/e2e-with-clock.sh <out-dir> [playwright args...]
# Writes <out-dir>/playwright.log, results.json, clock.jsonl, and freeze-judge.txt when something failed.
set -u
OUT=$1; shift
TOOLS="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT"
node -e '
const fs=require("fs"),out=process.argv[1];let lw=Date.now(),lm=performance.now();
setInterval(()=>{const w=Date.now(),m=performance.now();
 const skew=w-lw-(m-lm); if(Math.abs(skew)>500||m-lm>2500) fs.appendFileSync(out+"/clock.jsonl",JSON.stringify({at:new Date().toISOString(),wallDeltaMs:w-lw,monoDeltaMs:Math.round(m-lm),skewMs:Math.round(skew)})+"\n"); lw=w;lm=m;},1000);' "$OUT" &
CLOCK=$!
PLAYWRIGHT_JSON_OUTPUT_NAME="$OUT/results.json" npx playwright test --reporter=list,json --output "$OUT/test-results" "$@" > "$OUT/playwright.log" 2>&1
RC=$?
kill $CLOCK 2>/dev/null
if [ "$RC" -ne 0 ]; then node "$TOOLS/freeze-rule.mjs" judge "$OUT/clock.jsonl" "$OUT/results.json" "$OUT/freeze-judge.json" > "$OUT/freeze-judge.txt"; fi
echo "exit $RC" >> "$OUT/playwright.log"
exit $RC
