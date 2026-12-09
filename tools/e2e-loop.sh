#!/usr/bin/env bash
# Repeat the e2e from an unpacked tarball and keep everything per run (flake hunting).
# usage: tools/e2e-loop.sh <unpack-dir> <out-dir> [runs=30] [max-minutes=25]
# Per run N: <out>/run-N/{playwright.log,server.jsonl,test-results/(trace, video, screenshot on failure),shots/}
# Results are appended to <out>/results.txt as each run finishes. <out>/clock.jsonl is an independent wall/monotonic/boottime watcher.
set -u
UNPACK=$1; OUT=$2; RUNS=${3:-30}; MAXMIN=${4:-25}
mkdir -p "$OUT"; cd "$UNPACK" || exit 2
node -e '
const fs=require("fs"),out=process.argv[1];let lw=Date.now(),lm=performance.now();
setInterval(()=>{const w=Date.now(),m=performance.now(),b=Number(fs.readFileSync("/proc/uptime","utf8").split(" ")[0])*1000;
 const skew=w-lw-(m-lm); if(Math.abs(skew)>500||m-lm>2500) fs.appendFileSync(out+"/clock.jsonl",JSON.stringify({at:new Date().toISOString(),wallDeltaMs:w-lw,monoDeltaMs:Math.round(m-lm),skewMs:Math.round(skew)})+"\n"); lw=w;lm=m;},1000);' "$OUT" &
CLOCK=$!
END=$(( $(date +%s) + MAXMIN*60 ))
for i in $(seq 1 "$RUNS"); do
  [ "$(date +%s)" -ge "$END" ] && { echo "$(date +%T) stopped: time budget reached after $((i-1)) runs" >> "$OUT/results.txt"; break; }
  D="$OUT/run-$i"; mkdir -p "$D"
  S=$(date +%s); M=$(cut -d' ' -f1 /proc/uptime)
  E2E_DEBUG_LOG="$D/server.jsonl" SHOTS_DIR="$D/shots" npx playwright test --output "$D/test-results" > "$D/playwright.log" 2>&1
  RC=$?
  E=$(date +%s); M2=$(cut -d' ' -f1 /proc/uptime)
  MARK=$(grep -oE "✘|✓" "$D/playwright.log" | head -1)
  DIAG=$(grep -o "HANDLOOP-DIAG.*" "$D/playwright.log" | head -1)
  echo "$(date +%T) run $i exit $RC $MARK wall=$((E-S))s boot=$(python3 -c "print(round($M2-$M))")s $DIAG" >> "$OUT/results.txt"
  [ $RC -eq 0 ] && rm -rf "$D/test-results" "$D/shots"
done
kill $CLOCK 2>/dev/null
echo "$(date +%T) loop done" >> "$OUT/results.txt"
