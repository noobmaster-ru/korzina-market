// Маски прозрачности по замерам (утилита `mask-<имя>`). В PLAN §12 масок нет — [уточнить].

export interface MaskToken {
  /** `mask-image`: CSS-переменные внутри задают поведение по месту (компонент). */
  readonly image: string;
  readonly where: string;
}

export const masks = {
  /**
   * Края карусели «Горячих предложений» гаснут [9326]: у правого края цена 4-й карточки светлеет
   * с x ≈333 до 369 (глиф #202A37 → #5D646E на 350, #A9ADB1 на 369 — 65 % фона), слева так же
   * тает обрезок 1-й карточки (рамка фото на x 29,5 — 53 % фона): у края α 0,35
   * (`carousel-edge-fade`), полностью видно с 36 px. Сторона гаснет, только если за ней есть
   * скрытый контент: компонент ставит `--fade-start` / `--fade-end` = `carousel-edge-fade`
   * по прокрутке, без них край непрозрачный. В начале и в конце прокрутки — [уточнить] по видео.
   */
  'carousel-edge': {
    image:
      'linear-gradient(90deg, var(--fade-start, #000), #000 36px, #000 calc(100% - 36px), var(--fade-end, #000))',
    where: 'HotCarousel [9326]',
  },
} as const satisfies Record<string, MaskToken>;

export type MaskName = keyof typeof masks;
