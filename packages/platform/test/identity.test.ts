import { describe, expect, it } from 'vitest';
import { toExternalId } from '../src/index.ts';

describe('toExternalId', () => {
  it('приводит number, bigint и строку к одному number', () => {
    expect(toExternalId(279058397)).toBe(279058397);
    expect(toExternalId(279058397n)).toBe(279058397);
    expect(toExternalId('279058397')).toBe(279058397);
    // id канала в Telegram отрицательный
    expect(toExternalId('-1001234567890')).toBe(-1001234567890);
  });

  it('принимает границы безопасного целого', () => {
    expect(toExternalId(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);
    expect(toExternalId(String(Number.MIN_SAFE_INTEGER))).toBe(Number.MIN_SAFE_INTEGER);
    expect(toExternalId(BigInt(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('отвергает значения за пределами безопасного целого без потери точности', () => {
    expect(() => toExternalId(2 ** 53)).toThrow(RangeError);
    expect(() => toExternalId('9007199254740993')).toThrow(RangeError);
    expect(() => toExternalId(2n ** 53n + 1n)).toThrow(RangeError);
    expect(() => toExternalId(2n ** 64n)).toThrow(RangeError);
  });

  it('отвергает дробные числа, NaN и бесконечность', () => {
    expect(() => toExternalId(1.5)).toThrow(RangeError);
    expect(() => toExternalId(Number.NaN)).toThrow(RangeError);
    expect(() => toExternalId(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it('отвергает строки не в канонической десятичной записи', () => {
    for (const bad of ['', '007', '1e3', ' 1', '0x10', '+1', '1.0', '-0x1']) {
      expect(() => toExternalId(bad), bad).toThrow(RangeError);
    }
  });
});
