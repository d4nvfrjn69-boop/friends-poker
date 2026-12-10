import { describe, expect, it } from 'vitest';
import { applyCaps, MAX_VOIDS_PER_LOOP, MAX_VOIDS_PER_TEST } from '../../tools/freeze-rule.mjs';

const v = (file: string, title = 't') => ({ file, line: 1, title, freezeS: 80, freezeAt: '2026-12-10T12:00:00.000Z' });

describe('freeze-rule void caps (Paul r1 on pack 0532, blocking 2): at most 1 void per test, 3 per loop', () => {
  it('caps are 1 per test and 3 per loop', () => {
    expect(MAX_VOIDS_PER_TEST).toBe(1);
    expect(MAX_VOIDS_PER_LOOP).toBe(3);
  });
  it('three different tests voided once each: within the caps', () => {
    let all: any[] = [];
    for (const [run, f] of [[2, 'a.spec.ts'], [3, 'b.spec.ts'], [5, 'c.spec.ts']] as const) {
      const r = applyCaps(all, [v(f)], run);
      all = r.all;
      expect(r.overCap).toBe(false);
    }
    expect(all.length).toBe(3);
  });
  it('a second void of the same test is over the per-test cap', () => {
    const r1 = applyCaps([], [v('a.spec.ts')], 2);
    const r2 = applyCaps(r1.all, [v('a.spec.ts')], 7);
    expect(r2.overCap).toBe(true);
    expect(r2.run[0].overTestCap).toBe(true);
  });
  it('a fourth void in the loop (different tests) is over the per-loop cap', () => {
    let all: any[] = [];
    for (const [run, f] of [[1, 'a'], [2, 'b'], [3, 'c']] as const) all = applyCaps(all, [v(f + '.spec.ts')], run).all;
    const r = applyCaps(all, [v('d.spec.ts')], 4);
    expect(r.overCap).toBe(true);
    expect(r.run[0].overLoopCap).toBe(true);
  });
  it('two voids of the same test inside one run are over the per-test cap', () => {
    const r = applyCaps([], [v('a.spec.ts'), v('a.spec.ts')], 1);
    expect(r.overCap).toBe(true);
  });
});
