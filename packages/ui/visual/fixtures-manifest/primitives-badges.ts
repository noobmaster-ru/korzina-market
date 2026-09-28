// Фикстуры группы «primitives-badges» (этап 2.2). Формат и правила — visual/fixtures.manifest.ts.
//
// Фото под бейджами Hot и скидки на карточках: вырезка «пилюля ± 8 px». Пилюля эталона из
// вырезки стёрта (`erase`, заливка по соседям — visual/lib/inpaint.ts): раньше она была
// впечатана, и история проходила даже без бейджа (ревью 2.2: скрытый бейдж — «OK p95 0»).
// Теперь край пилюли эталона находит пару только у края нашего бейджа; скрытый или уменьшенный
// бейдж даёт FAIL. Координаты пилюль — замер `measure` (row/col по ободку).
import type { FixtureEntry } from '../fixtures.manifest.ts';

/** Координата на сетке device px (1/3 CSS px). */
const grid = (v: number) => Math.round(v * 3) / 3;

/**
 * Вырезка под пилюлю (x; y; w × h) с запасом 8 px со всех сторон. `pillWidth` — ширина пилюли
 * эталона для стирания, если она уже рамки вырезки (у скидок ширина — по тексту).
 */
function around(
  name: string,
  ref: string,
  pill: { x: number; y: number; width: number; height: number },
  notes: string,
  pillWidth = pill.width,
): FixtureEntry {
  const rect = {
    x: grid(pill.x - 8),
    y: grid(pill.y - 8),
    width: grid(pill.width + 16),
    height: grid(pill.height + 16),
  };
  return {
    name,
    ref,
    rect,
    erase: [{ ...pill, width: pillWidth, radius: pill.height / 2, what: 'пилюля эталона' }],
    notes: `${notes}; пилюля эталона стёрта`,
  };
}

/** Hot в сетке: 62,67 × 25,33 (по y на части карточек 25,67 — берём с запасом). */
const HOT = { width: 62.67, height: 25.67 };
/** Малый Hot в карусели «Горячих»: 50,67 × 21. */
const HOT_SM = { width: 50.67, height: 21 };
/**
 * Бейдж скидки: рамка вырезки — 61 × 25 (истории DiscountBadge кладут фикстуру в этот бокс),
 * стирается пилюля своей ширины — по тексту (замер 9318, см. DiscountBadge): «-33%» 60,33,
 * «-60%» 60,67, «-87%» 59,33, «-80%» 60,67.
 */
const DISCOUNT = { width: 61, height: 25 };

export const fixtures: FixtureEntry[] = [
  around('hot-9300-3', '9300', { x: 18.33, y: 396, ...HOT }, 'Hot, 3-я карточка сетки'),
  around('hot-9318-1', '9318', { x: 18.33, y: 89, ...HOT }, '«Акции», Hot 1-й карточки'),
  around('hot-9318-2', '9318', { x: 208.33, y: 89, ...HOT }, '«Акции», Hot 2-й карточки'),
  around('hot-9318-3', '9318', { x: 18.33, y: 397, ...HOT }, '«Акции», Hot 3-й карточки'),
  around('hot-9318-4', '9318', { x: 208.33, y: 397, ...HOT }, '«Акции», Hot 4-й карточки'),
  around('hot-9321-2', '9321', { x: 208.33, y: 160.67, ...HOT }, 'Избранное, Hot 2-й карточки'),
  around(
    'hot-9326-1',
    '9326',
    { x: 48.67, y: 452.33, ...HOT_SM },
    'Карусель «Горячих», 1-я карточка',
  ),
  around(
    'hot-9326-2',
    '9326',
    { x: 184.33, y: 452.33, ...HOT_SM },
    'Карусель «Горячих», 2-я карточка',
  ),
  around(
    'discount-9318-1',
    '9318',
    { x: 18.33, y: 266.67, ...DISCOUNT },
    '«Акции», «-33%» (лайм)',
    60.33,
  ),
  around(
    'discount-9318-2',
    '9318',
    { x: 208.33, y: 266.67, ...DISCOUNT },
    '«Акции», «-60%»',
    60.67,
  ),
  around('discount-9318-3', '9318', { x: 18.33, y: 574.67, ...DISCOUNT }, '«Акции», «-87%»', 59.33),
  around(
    'discount-9318-4',
    '9318',
    { x: 208.33, y: 574.67, ...DISCOUNT },
    '«Акции», «-80%»',
    60.67,
  ),
];
