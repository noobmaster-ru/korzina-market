import { describe, expect, it } from 'vitest';
import { keyboardInset } from '../src/shell/keyboard.ts';

// Нав-бар над клавиатурой [9319], §5.1.
describe('keyboardInset', () => {
  it('клавиатуры нет — 0', () => {
    expect(keyboardInset(719, { height: 719, offsetTop: 0 })).toBe(0);
  });

  it('iOS: layout-вьюпорт прежний, visual viewport сжат клавиатурой (9319: 336)', () => {
    expect(keyboardInset(718.67, { height: 382.67, offsetTop: 0 })).toBeCloseTo(336);
  });

  it('iOS прокрутил visual viewport внутри layout — сдвиг не считается клавиатурой', () => {
    expect(keyboardInset(719, { height: 383, offsetTop: 100 })).toBe(236);
  });

  it('Android: Telegram сжал сам WebView — разницы нет', () => {
    expect(keyboardInset(383, { height: 383, offsetTop: 0 })).toBe(0);
  });

  it('доли пикселя от округления — не клавиатура', () => {
    expect(keyboardInset(719, { height: 718.67, offsetTop: 0 })).toBe(0);
  });
});
