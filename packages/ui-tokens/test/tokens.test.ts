import { describe, expect, it } from 'vitest';
import { colors, gradients, telegramColors } from '../src/index.ts';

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

  it('совпадают с tg-header и крайними точками gradient-page', () => {
    expect(telegramColors.header).toBe(colors['tg-header']);
    const stops = gradients.page.base.match(/#[0-9A-F]{6}/gi) ?? [];
    expect(stops.at(0)).toBe(telegramColors.background);
    expect(stops.at(-1)).toBe(telegramColors.bottomBar);
  });
});
