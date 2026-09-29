import { describe, expect, it } from 'vitest';
import { isLowEndDevice, markDevicePerformance } from '../src/platform/index.ts';

// Класс устройства из user agent Telegram для Android (§5.3): LOW — слабый.

const android = (performanceClass: string) =>
  'Mozilla/5.0 (Linux; Android 14; SM-A546B Build/UP1A.231005.007; wv) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Version/4.0 Chrome/129.0.6668.100 Mobile Safari/537.36 ' +
  `Telegram-Android/11.2.3 (Samsung SM-A546B; Android 14; SDK 34; ${performanceClass})`;

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

describe('isLowEndDevice', () => {
  it.each([
    ['LOW', true],
    ['AVERAGE', false],
    ['HIGH', false],
  ])('Telegram-Android, класс %s → %s', (performanceClass, low) => {
    expect(isLowEndDevice(android(performanceClass))).toBe(low);
  });

  it.each([
    ['iOS', IPHONE],
    ['LOW не в скобках Telegram', `${IPHONE} LOW`],
    ['пусто', ''],
  ])('%s — не слабый', (_, userAgent) => {
    expect(isLowEndDevice(userAgent)).toBe(false);
  });
});

describe('markDevicePerformance', () => {
  it('LOW — data-perf="low" на корне, иначе атрибута нет', () => {
    const low = document.createElement('html');
    markDevicePerformance(low, android('LOW'));
    expect(low.dataset.perf).toBe('low');

    const average = document.createElement('html');
    markDevicePerformance(average, android('AVERAGE'));
    expect(average.hasAttribute('data-perf')).toBe(false);
  });
});
