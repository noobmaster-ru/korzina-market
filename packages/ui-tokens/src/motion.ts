// Motion (PLAN §12.7). Анимаций на скриншотах не видно: pressed — по PLAN, остальное —
// системные кривые, подробности по видео-референсу [уточнить]. Везде учитываем
// `prefers-reduced-motion`.

/** Нажатие: `scale(.97)` + `filter: brightness(.96)`, 120 мс — утилита `pressable`. */
export const press = {
  scale: 0.97,
  brightness: 0.96,
  durationMs: 120,
} as const;

/**
 * Длительности переходов компонентов, мс (`--transition-duration-<имя>`, утилита
 * `duration-<имя>`). В §12.7 чисел нет, анимаций на скриншотах не видно — значения по умолчанию,
 * не замер; сверить по видео-референсу (§12.7, §19 п. 29) [уточнить].
 */
export const durations = {
  /** Раскрытие пункта FAQ: высота панели и поворот шеврона (Accordion). */
  accordion: 250,
  /** Переезд ползунка SegmentedControl (RUB / KZT) — как нажатие, 120 мс. */
  segment: 120,
} as const satisfies Record<string, number>;

/**
 * Кривые. PLAN: «используем системные кривые» без значений — берём стандартную кривую CSS
 * `ease` [уточнить по видео-референсу]. В CSS — `--ease-standard` (утилита `ease-standard`).
 */
export const easing = {
  standard: 'ease',
} as const;

/**
 * Шиммер скелетона `#DCE1E8→#E6EAF0` (§12.1 `skeleton`): блик проходит слева направо.
 * Длительность в PLAN не задана [уточнить]. В CSS — `--animate-shimmer`, утилита `skeleton`.
 */
export const shimmer = {
  durationMs: 1500,
  timing: 'linear',
} as const;

/**
 * Переходы из §12.7 — без чисел [уточнить]: шторка — slide-up и fade подложки, карусели —
 * свайп (Embla), переходы экранов — View Transitions, где поддерживаются.
 */
export const transitions = {
  sheet: 'slide-up + fade подложки',
  carousel: 'свайп',
  screen: 'View Transitions',
} as const;
