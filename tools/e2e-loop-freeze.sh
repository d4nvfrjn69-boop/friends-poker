#!/usr/bin/env bash
# One e2e loop from an unpack, with the freeze rule (test-only, approved by Gork):
# a failed test is VOID when the clock watcher logged a freeze > 30 s that overlaps it; a void test is re-run ONCE in this run;
# a second failure counts as a real fail. Passed tests are never voided. Timeouts are not changed (15 s screenshot limit stays).
# No deletes: every run keeps its shots, results and re-run artifacts.
# usage: e2e-loop-freeze.sh <unpack-dir> <out-dir> <runs> <max-minutes>
set -u
UNPACK=$1; OUT=$2; RUNS=${3:-12}; MAXMIN=${4:-90}
TOOLS="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT"; cd "$UNPACK" || exit 2
node -e '
const fs=require("fs"),out=process.argv[1];let lw=Date.now(),lm=performance.now();
setInterval(()=>{const w=Date.now(),m=performance.now();
 const skew=w-lw-(m-lm); if(Math.abs(skew)>500||m-lm>2500) fs.appendFileSync(out+"/clock.jsonl",JSON.stringify({at:new Date().toISOString(),wallDeltaMs:w-lw,monoDeltaMs:Math.round(m-lm),skewMs:Math.round(skew)})+"\n"); lw=w;lm=m;},1000);' "$OUT" &
CLOCK=$!
END=$(( $(date +%s) + MAXMIN*60 ))
esc() { node -e 'console.log(process.argv[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))' "$1"; }
for i in $(seq 1 "$RUNS"); do
  [ "$(date +%s)" -ge "$END" ] && { echo "$(date +%T) stopped: time budget reached after $((i-1)) runs" >> "$OUT/results.txt"; break; }
  D="$OUT/run-$i"; mkdir -p "$D"
  LOAD=$(cut -d' ' -f1-3 /proc/loadavg)
  S=$(date +%s)
  E2E_DEBUG_LOG="$D/server.jsonl" SHOTS_DIR="$D/shots" PLAYWRIGHT_JSON_OUTPUT_NAME="$D/results.json" \
    npx playwright test --reporter=list,json --output "$D/test-results" > "$D/playwright.log" 2>&1
  RC=$?
  E=$(date +%s)
  PASSED=$(grep -oE "[0-9]+ passed" "$D/playwright.log" | tail -1); FAILED=$(grep -oE "[0-9]+ failed" "$D/playwright.log" | tail -1)
  VERDICT=clean; [ "$RC" -ne 0 ] && VERDICT=FAIL
  if [ "$RC" -ne 0 ] && [ -f "$D/results.json" ]; then
    node "$TOOLS/freeze-rule.mjs" judge "$OUT/clock.jsonl" "$D/results.json" "$D/freeze-judge.json" > "$D/freeze-judge.txt"
    NV=$(node -e 'const j=require(process.argv[1]);console.log(j.void.length)' "$D/freeze-judge.json")
    NR=$(node -e 'const j=require(process.argv[1]);console.log(j.real.length)' "$D/freeze-judge.json")
    if [ "$NV" -gt 0 ] && [ "$NR" -eq 0 ]; then
      k=0; BAD=0
      while IFS=$'\t' read -r F L T FZ; do
        k=$((k+1)); R="$D/rerun-$k"; mkdir -p "$R"
        E2E_DEBUG_LOG="$R/server.jsonl" SHOTS_DIR="$R/shots" PLAYWRIGHT_JSON_OUTPUT_NAME="$R/results.json" \
          npx playwright test "$F" -g "$(esc "$T")" --reporter=list,json --output "$R/test-results" > "$R/playwright.log" 2>&1
        RRC=$?
        RP=$(grep -oE "[0-9]+ passed" "$R/playwright.log" | tail -1)
        [ "$RRC" -ne 0 ] && BAD=1
        if [ "$RRC" -eq 0 ]; then OUTCOME="re-run passed"; else OUTCOME="re-run FAILED -> real fail"; fi
        echo "$(date +%T) run $i VOID (freeze ${FZ} s = clock-log gap) $F:$L $T -> $OUTCOME ($RP)" >> "$OUT/voided.txt"
      done < <(node -e 'const j=require(process.argv[1]);for(const v of j.void)console.log([v.file,v.line,v.title,v.freezeS].join("\t"))' "$D/freeze-judge.json")
      # caps (Paul r1 on pack 0532): at most 1 void per test, 3 per loop; over the cap = the loop is not green
      node "$TOOLS/freeze-rule.mjs" cap "$OUT" "$i" "$D/freeze-judge.json" "$OUT/voided.json" >> "$OUT/voided.txt"; CAPRC=$?
      if [ "$CAPRC" -eq 3 ]; then VERDICT="FAIL (void cap exceeded)"; elif [ "$BAD" -eq 0 ]; then VERDICT="clean-after-void-rerun"; else VERDICT="FAIL (void re-run failed)"; fi
    elif [ "$NV" -gt 0 ]; then
      node "$TOOLS/freeze-rule.mjs" cap "$OUT" "$i" "$D/freeze-judge.json" "$OUT/voided.json" >> "$OUT/voided.txt"
      VERDICT="FAIL ($NR real fail, $NV void)"
    fi
  fi
  echo "$(date +%T) run $i exit $RC verdict=$VERDICT load_before=[$LOAD] wall=$((E-S))s $PASSED $FAILED" >> "$OUT/results.txt"
done
kill $CLOCK 2>/dev/null
node "$TOOLS/freeze-rule.mjs" summary "$OUT" "$OUT/voided.json" >> "$OUT/results.txt"
echo "$(date +%T) loop done" >> "$OUT/results.txt"
