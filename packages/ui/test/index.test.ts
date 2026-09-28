// Публичный экспорт пакета (src/index.ts): каждый компонент и функция из файлов компонентов
// доступны из `@tema/ui`, кроме служебных классов-констант, которые делят компоненты между собой.
import { describe, expect, it } from 'vitest';
import * as api from '../src/index.ts';

/** Все файлы компонентов (без историй). */
const modules = import.meta.glob<Record<string, unknown>>(
  ['../src/{navigation,controls,cards,sheets,misc}/*.tsx', '!../src/**/*.stories.tsx'],
  { eager: true },
);

/** Строки классов, общие для нескольких компонентов: наружу не нужны. */
const INTERNAL = new Set(['IMAGE_SLOT', 'NOTICE_CARD', 'SECTION_SURFACE']);

describe('src/index.ts', () => {
  it('экспортирует все компоненты и функции файлов компонентов', () => {
    const missing: string[] = [];
    for (const [file, exports] of Object.entries(modules)) {
      for (const name of Object.keys(exports)) {
        if (INTERNAL.has(name)) continue;
        if (!(name in api)) missing.push(`${file}: ${name}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('компоненты — функции, cx — склейка классов', () => {
    for (const [name, value] of Object.entries(api)) {
      expect(typeof value, name).toBe('function');
    }
    expect(api.cx('a', false, 'b')).toBe('a b');
  });
});
