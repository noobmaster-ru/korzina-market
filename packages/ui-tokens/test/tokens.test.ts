import { describe, expect, it } from 'vitest';
import { telegramColors } from '../src/index.ts';

describe('telegramColors', () => {
  it('значения по PLAN §5.2 / §12.1', () => {
    expect(telegramColors).toEqual({
      header: '#8CFF8C',
      background: '#F8FAFE',
      bottomBar: '#EDF1F7',
    });
  });

  it('все цвета в формате #RRGGBB — другой формат Telegram не примет', () => {
    for (const color of Object.values(telegramColors)) {
      expect(color).toMatch(/^#[0-9A-F]{6}$/i);
    }
  });
});
