// Freeze rule (test-only, approved by Gork): a failed test is VOID when the clock watcher logged a freeze of more than 30 s that
// overlaps the test; a void test is re-run once, and a second failure counts as a real fail. Nothing here changes timeouts.
// usage:
//   node tools/freeze-rule.mjs judge  <clock.jsonl> <playwright-results.json> <out.json>
//       -> out.json { failed: [...], void: [{title, file, line, freezeS, freezeAt}], real: [...] }
//   node tools/freeze-rule.mjs cap  <out-dir> <run-number> <freeze-judge.json> <voided.json>
//       -> applies the caps (Paul r1 on pack 0532, blocking 2): at most 1 void per test and at most 3 voids per loop. Updates <voided.json>.
//          Prints one line per void with the clock-log gap (freeze length and when it was logged), and CAP-EXCEEDED lines.
//          exit 0 = within the caps, exit 3 = over a cap (the loop is not green).
//   node tools/freeze-rule.mjs summary <out-dir> <voided.json>
//       -> loop summary incl. cap status (written to <out-dir>/loop-summary.txt)
import fs from 'node:fs';

const FREEZE_MS = 30_000;
import { pathToFileURL } from 'node:url';
const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
const [, , cmd, ...args] = isMain ? process.argv : [null, null, 'none'];

export const MAX_VOIDS_PER_TEST = 1;
export const MAX_VOIDS_PER_LOOP = 3;

/** Apply the void caps to the voids of one run. voids: list of {run, file, line, title, freezeS, freezeAt}. */
export function applyCaps(previous, runVoids, run) {
  const all = previous.map((v) => ({ ...v }));
  const out = [];
  for (const v of runVoids) {
    const key = `${v.file}:${v.line} ${v.title}`;
    const sameTest = all.filter((x) => `${x.file}:${x.line} ${x.title}` === key).length;
    const entry = { ...v, run, key, overTestCap: sameTest + 1 > MAX_VOIDS_PER_TEST, overLoopCap: all.length + 1 > MAX_VOIDS_PER_LOOP };
    entry.overCap = entry.overTestCap || entry.overLoopCap;
    all.push(entry);
    out.push(entry);
  }
  return { all, run: out, overCap: all.some((x) => x.overCap) };
}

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
if (cmd === 'cap') {
  const [outDir, runNo, judgeFile, voidedFile] = args;
  const judge = JSON.parse(fs.readFileSync(judgeFile, 'utf8'));
  const previous = fs.existsSync(voidedFile) ? JSON.parse(fs.readFileSync(voidedFile, 'utf8')) : [];
  const r = applyCaps(previous, judge.void, Number(runNo));
  fs.writeFileSync(voidedFile, JSON.stringify(r.all, null, 2));
  for (const v of r.run) {
    const gap = `clock-log gap ${v.freezeS} s (freeze logged ending ${v.freezeAt})`;
    console.log(`VOID run ${runNo} ${v.key} | ${gap}${v.overTestCap ? ' | CAP-EXCEEDED: more than 1 void for this test' : ''}${v.overLoopCap ? ` | CAP-EXCEEDED: more than ${MAX_VOIDS_PER_LOOP} voids in the loop` : ''}`);
  }
  process.exit(r.overCap ? 3 : 0);
}
if (cmd === 'summary') {
  const [outDir, voidedFile] = args;
  const all = fs.existsSync(voidedFile) ? JSON.parse(fs.readFileSync(voidedFile, 'utf8')) : [];
  const lines = [`voids: ${all.length} (caps: at most ${MAX_VOIDS_PER_TEST} per test, ${MAX_VOIDS_PER_LOOP} per loop)`];
  for (const v of all) lines.push(`  run ${v.run} ${v.key} | clock-log gap ${v.freezeS} s (freeze logged ending ${v.freezeAt})${v.overCap ? ' | CAP-EXCEEDED' : ''}`);
  lines.push(all.some((x) => x.overCap) ? 'VOID CAP EXCEEDED: the loop is not green' : 'void caps: ok');
  fs.writeFileSync(`${outDir}/loop-summary.txt`, lines.join('\n') + '\n');
  console.log(lines.join('\n'));
  process.exit(all.some((x) => x.overCap) ? 3 : 0);
}
if (isMain) { console.error('unknown command'); process.exit(2); }
