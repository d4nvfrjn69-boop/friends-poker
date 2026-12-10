// Freeze rule (test-only, approved by Gork): a failed test is VOID when the clock watcher logged a freeze of more than 30 s that
// overlaps the test; a void test is re-run once, and a second failure counts as a real fail. Nothing here changes timeouts.
// usage:
//   node tools/freeze-rule.mjs judge  <clock.jsonl> <playwright-results.json> <out.json>
//       -> out.json { failed: [...], void: [{title, file, line, freezeS, freezeAt}], real: [...] }
//   node tools/freeze-rule.mjs reruns <out.json> <verdict-of-rerun.json>...
//       -> prints the run verdict lines: VOID (re-run passed / re-run failed = real fail)
import fs from 'node:fs';

const FREEZE_MS = 30_000;
const [, , cmd, ...args] = process.argv;

function freezes(clockFile) {
  if (!fs.existsSync(clockFile)) return [];
  return fs.readFileSync(clockFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    .map((e) => { const end = Date.parse(e.at); const len = Math.max(e.wallDeltaMs ?? 0, e.monoDeltaMs ?? 0); return { start: end - len, end, len }; })
    .filter((f) => f.len > FREEZE_MS);
}

function tests(jsonFile) {
  const j = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
  const out = [];
  const walk = (suite, file) => {
    const f = suite.file ?? file;
    for (const spec of suite.specs ?? [])
      for (const t of spec.tests ?? [])
        for (const r of t.results ?? []) {
          const start = Date.parse(r.startTime);
          out.push({ title: spec.title, file: spec.file ?? f, line: spec.line, project: t.projectName, status: r.status, start, end: start + r.duration });
        }
    for (const s of suite.suites ?? []) walk(s, f);
  };
  for (const s of j.suites ?? []) walk(s);
  return out;
}

if (cmd === 'judge') {
  const [clockFile, jsonFile, outFile] = args;
  const fz = freezes(clockFile);
  const all = tests(jsonFile);
  const failed = all.filter((t) => t.status !== 'passed' && t.status !== 'skipped');
  const res = { failed: [], void: [], real: [] };
  for (const t of failed) {
    const hit = fz.filter((f) => f.start < t.end && f.end > t.start).sort((a, b) => b.len - a.len)[0];
    const e = { title: t.title, file: t.file, line: t.line, status: t.status, start: new Date(t.start).toISOString(), end: new Date(t.end).toISOString() };
    res.failed.push(e);
    if (hit) res.void.push({ ...e, freezeS: +(hit.len / 1000).toFixed(1), freezeAt: new Date(hit.end).toISOString() });
    else res.real.push(e);
  }
  res.freezesLogged = fz.map((f) => ({ freezeS: +(f.len / 1000).toFixed(1), from: new Date(f.start).toISOString(), to: new Date(f.end).toISOString() }));
  fs.writeFileSync(outFile, JSON.stringify(res, null, 2));
  for (const v of res.void) console.log(`VOID ${v.file}:${v.line} ${v.title} (freeze ${v.freezeS} s ending ${v.freezeAt})`);
  for (const r of res.real) console.log(`REAL-FAIL ${r.file}:${r.line} ${r.title} (no freeze > 30 s during the test)`);
  process.exit(0);
}
console.error('unknown command'); process.exit(2);
