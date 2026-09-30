// Фикстуры группы «screens-suppliers» (этап 2, шаг 3; этап 6). Формат и правила —
// visual/fixtures.manifest.ts.
import type { FixtureEntry } from '../fixtures.manifest.ts';

export const fixtures: FixtureEntry[] = [
  // 9446 (фильтр по трём категориям): список с 286 — на 85,33 ниже 9314, фото аватаров на тех же
  // местах строки: 309,67 / 406,67 / 502,67 (ISMAT и Salimjon — фикстуры 9314). 4-я строка уходит
  // под нав-бар (видно 30 px) — плейсхолдер под маской, как 5-я строка 9314.
  {
    name: 'supplier-avatar-9446-3',
    ref: '9446',
    rect: { x: 26, y: 502.67, width: 68.33, height: 68.33 },
    notes: 'KIDS_SAD, 3-я строка списка с фильтром',
  },
];
