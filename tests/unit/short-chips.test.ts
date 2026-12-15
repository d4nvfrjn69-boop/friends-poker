import { describe, it, expect } from 'vitest';
import { shortChips } from '../../shared/strings.ts';

// Compact seat tags (100 px) show a short stack plus the word "chips".
describe('shortChips', () => {
  it('shortens thousands and millions, keeps small stacks exact', () => {
    expect(shortChips(0)).toBe('0');
    expect(shortChips(950)).toBe('950');
    expect(shortChips(4950)).toBe('4.9K');
    expect(shortChips(5000)).toBe('5K');
    expect(shortChips(12500)).toBe('13K');
    expect(shortChips(50000)).toBe('50K');
    expect(shortChips(1234567)).toBe('1.2M');
    expect(shortChips(250_000_000)).toBe('250M');
    expect(shortChips(999_999_999)).toBe('999M');
    expect(shortChips(1_500_000_000)).toBe('1.5B');
  });
});
