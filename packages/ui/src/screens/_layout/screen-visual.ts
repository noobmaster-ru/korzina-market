// Параметр `visual` экранных историй (этап 2, шаг 3): весь кадр без `place` и `region`, прокрутка —
// из манифеста эталонов, маски — только объяснимые. Только для историй: в пакет не экспортируется.

import type { VisualParams } from '../../../visual/harness/shared.ts';
import { refsManifest } from '../../../visual/refs.manifest.ts';

type Masks = NonNullable<VisualParams['masks']>;

/** Координата на сетке device px (1/3 CSS px). */
const grid = (v: number) => Math.round(v * 3) / 3;

export const SCREEN_CORNER_REASON =
  'Скругление экрана iPhone (чёрный угол рамки телефона) — не часть webview';

/**
 * Профиль чёрного угла экрана внизу эталона: [y, x правой границы тёмного (яркость < 225)] слева;
 * справа — зеркально (390 − x). Замер по строкам device px на 9294, 9295, 9296, 9321 — совпадает
 * до 1 device px; сплошной чёрный — 0–44,67 × 666,33–718,67 (`measure match 000000`). Угол один
 * на всех эталонах (рамка телефона), поэтому маска общая для всех экранных историй.
 */
const CORNER_PROFILE: ReadonlyArray<readonly [y: number, x: number]> = [
  [650, 0.33],
  [668, 0.67],
  [676, 1],
  [682, 1.67],
  [686, 2.67],
  [690, 3.67],
  [694, 5.33],
  [698, 7.33],
  [702, 10.33],
  [706, 14],
  [708, 16.33],
  [710, 19],
  [712, 22],
  [714, 26],
  [716, 31.67],
  [718, 44.67],
] as const;

/** Низ кадра 718,67 (2156 / 3). */
const FRAME_BOTTOM = 718.67;

/**
 * Маски чёрных нижних углов экрана: ступеньки по профилю, у каждой ширина — граница тёмного
 * в нижней строке ступеньки + 1 px на сглаживание. Край контента у угла (нав-бар начинается с 9)
 * остаётся в сравнении, кроме пояса допуска 2 px у самих масок.
 */
export function screenCornerMasks(reason = SCREEN_CORNER_REASON): Masks {
  const masks: Masks = [];
  for (let i = 0; i < CORNER_PROFILE.length; i++) {
    const [y] = CORNER_PROFILE[i] as readonly [number, number];
    const next = CORNER_PROFILE[i + 1];
    const bottom = next ? next[0] : FRAME_BOTTOM;
    // Самая широкая строка ступеньки — нижняя: берём границу следующей точки профиля.
    const edge = (next ?? CORNER_PROFILE[i])?.[1] ?? 0;
    const width = grid(edge + 1);
    const height = grid(bottom - y);
    masks.push({ x: 0, y, width, height, reason });
    masks.push({ x: grid(390 - width), y, width, height, reason });
  }
  return masks;
}

/**
 * Полоса нав-бара на экранах без доступа [9325, 9328] (compareOnly манифеста 622–718,67). Сквозь
 * бар и вокруг него конкурент показывает сетку, размытую под замком, а мы — саму сетку
 * [решение 5]: у нас в полосе резкие подписи и фото плиток, у эталона — ни одной границы. Сам бар
 * на этих эталонах сверяют истории BottomNav Home9325 и Catalog9328 — без контента под баром.
 */
export const NAV_OVER_LOCKED_GRID: Masks[number] = {
  x: 0,
  y: 622,
  width: 390,
  height: 96.67,
  reason:
    'Сетка сквозь нав-бар и вокруг него: у конкурента размыта под замком, у нас видна ' +
    '[решение 5]; бар сверяют истории BottomNav Home9325 / Catalog9328',
};

export interface ScreenVisualOptions {
  /** Маски поверх масок манифеста и углов экрана — каждая с объяснимым `reason`. */
  masks?: Masks;
  /** Прокрутка TabScreen; по умолчанию — `scrollY` эталона из visual/refs.manifest.ts. */
  scrollY?: number;
}

/**
 * `visual` экранной истории: эталон `ref`, весь кадр (без `region` и `place`), маски углов экрана
 * и `scrollY` из манифеста. Маски манифеста (индикатор Home, бренд, клавиатура) и его
 * `compareOnly` харнесс добавляет сам.
 */
export function screenVisual(ref: string, options: ScreenVisualOptions = {}): VisualParams {
  const scrollY = options.scrollY ?? refsManifest[ref]?.scrollY;
  return {
    ref,
    masks: [...screenCornerMasks(), ...(options.masks ?? [])],
    ...(scrollY === undefined ? {} : { scrollY }),
  };
}
