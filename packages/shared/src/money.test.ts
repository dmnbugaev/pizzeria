import { describe, expect, it } from 'vitest';
import {
  addMinorUnits,
  assertMinorUnits,
  formatRub,
  multiplyCoefficient,
  multiplyMinorUnits,
  percentageOfMinorUnits,
} from './money.js';

describe('money', () => {
  it('uses integer minor units', () => {
    expect(addMinorUnits(65000, 7000, 12000)).toBe(84000);
    expect(multiplyMinorUnits(84000, 2)).toBe(168000);
    expect(multiplyCoefficient(65000, 1.4)).toBe(91000);
    expect(percentageOfMinorUnits(180000, 0.1)).toBe(18000);
  });

  it('rejects invalid amounts and quantities', () => {
    expect(() => assertMinorUnits(10.5)).toThrow();
    expect(() => assertMinorUnits(-1)).toThrow();
    expect(() => multiplyMinorUnits(100, 0)).toThrow();
    expect(() => percentageOfMinorUnits(100, 1.1)).toThrow();
  });

  it('formats rubles for Russian locale', () => {
    expect(formatRub(177000)).toMatch(/1\s770/);
    expect(formatRub(177000)).toContain('₽');
  });
});
