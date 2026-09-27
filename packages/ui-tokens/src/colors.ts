// Цвета дизайн-системы (PLAN §12.1). Значения — замеры скриншотов конкурента, переведённые
// из Display P3 в sRGB (§12.0), hex в верхнем регистре, как в PLAN. Альтернативные замеры
// из скобок PLAN — в `colorAlternatives`, «≈» и «[уточнить]» помечены в комментариях.
// Градиенты и составные рецепты (ободки, кольца, блики, свечения) — в gradients.ts.
//
// В CSS каждый токен становится `--color-<токен>` (утилиты `bg-accent`, `text-text-strong`,
// `border-divider`), см. scripts/theme-css.ts.

export type HexColor = `#${string}`;
export type RgbaColor = `rgba(${number}, ${number}, ${number}, ${number})`;
export type Color = HexColor | RgbaColor;

/**
 * Базовые цвета, на которые ссылается §12.3 («on-accent», «белый»), но которых нет
 * в таблицах §12.1 отдельной строкой.
 */
export const baseColors = {
  /** «Белый»: цифра бейджа, `hot`, `nav-badge`, `btn-primary`, `cta`, иконка пламени. */
  white: '#FFFFFF',
  /** Текст на акцентном фоне — активный таб (`tab`: on-accent / muted-strong). */
  'on-accent': '#FFFFFF',
} as const satisfies Record<string, Color>;

/** Бренд и акценты (§12.1). */
export const brandColors = {
  /** Нативный хедер Telegram, `setHeaderColor` (§5.2, шаг 3). */
  'tg-header': '#8CFF8C',
  /** Синий хедер, баннеры. */
  'brand-blue': '#0A80FB',
  /**
   * Декор хедера — SVG-ассет заказчика: `position:absolute; inset:0; overflow:hidden;
   * pointer-events:none`, лого и поиск над ним.
   */
  'hero-decor': '#2F92FE',
  /** Логотип, баннеры. */
  'brand-lime': '#B0FC73',
  /** Иконки в иконбоксах, цифры в табах, шеврон FAQ. */
  accent: '#1684FE',
  /** Активный сегмент RUB. */
  'accent-text': '#096FE8',
  /** Счётчик у сердца в синем хедере: фон. */
  'hero-counter-bg': '#FFFFFF',
  /** Счётчик у сердца в синем хедере: цифра. */
  'hero-counter-fg': '#2A90FD',
  /** Плашка «ВАЖНО!»: фон. */
  'important-bg': '#202A36',
  /** Плашка «ВАЖНО!»: текст. */
  'important-fg': '#FEF06B',
} as const satisfies Record<string, Color>;

/** Поверхности и линии (§12.1). */
export const surfaceColors = {
  surface: '#FFFFFF',
  'surface-soft': '#FCFDFD',
  /**
   * ≈`#F7F8F9`. Наблюдаемый градиент `#E5E7EB→#F2F4F5` — тень галереи сверху, поэтому
   * галерея лежит слоем выше (`z-gallery`, §5.1).
   */
  'price-card-bg': '#F7F8F9',
  /** Подложка шторки; вместе с `backdrop-blur-backdrop` (8px), на LOW-устройствах без blur. */
  backdrop: 'rgba(15, 23, 42, 0.45)',
  /** Скелетон загрузки; шиммер `#DCE1E8→#E6EAF0` — `--gradient-shimmer` и утилита `skeleton`. */
  skeleton: '#DCE1E8',
  /** Заглушка «нет картинки», статичная. */
  placeholder: '#DCE1E8',
  iconbox: '#E5F0FD',
  'iconbox-neutral': '#EFF1F5',
  /**
   * Замер 9296 по дорожке вдали от ползунка: #E5ECF5…#E6EDF5 (у верхнего края #E8EEF5);
   * в PLAN `#E6ECF2` — ΔB +3 при допуске ±1. [уточнить] PLAN §12.1.
   */
  'segment-track': '#E6EDF5',
  'segment-border': '#D8DFE8',
  'segment-thumb': '#FFFFFF',
  'chip-tg-bg': '#DCF0FB',
  'chip-tg-fg': '#1687BD',
  'chip-bg': '#E8EEF4',
  'chip-fg': '#707D8C',
  /** Разделитель, 1px. */
  divider: '#EAECF0',
  /**
   * Линия inset снизу у «фаски» (+ внешняя граница 1px `#FFF`): поиск, кнопки-кружки, табы,
   * нав-бар, карточки товара. Утилиты `bevel` / `inset-shadow-bevel` (§12.2).
   */
  'bevel-line': '#EEF1F6',
  /** Рамка фото, 1px. */
  'border-photo': '#EFF2F6',
  /** Рамка галереи, 1px. */
  'border-gallery': '#F3F7FB',
  'sheet-handle': '#A7B2BE',
  'heart-btn-bg': 'rgba(255, 255, 255, 0.9)',
  /**
   * Пилюля PhotoDots: полупрозрачное затемнение (PLAN: «полупрозрачная пилюля… точные
   * значения снять на однотонном фото»). Замер 9318, пилюля нижней правой карточки: фото под
   * пилюлей (интерполяция между строками над и под ней) темнее на 5–9% — на светлом
   * 234 → 215, на красном R 247 → 225. На 9301 поверх чёрной ткани затемнения не видно.
   * [уточнить] внести в PLAN §12.1.
   */
  'dots-pill-bg': 'rgba(0, 0, 0, 0.07)',
  /**
   * Светлая рамка пилюли PhotoDots, 1–1,5px (толщина — `photoDots.pillBorder` в sizes.ts).
   * [уточнить] Значение — оценка по 9301/9318 (белый ≈30–35% поверх фото).
   */
  'dots-pill-border': 'rgba(255, 255, 255, 0.35)',
  /** Неактивная точка, ≈. */
  'dots-inactive': 'rgba(255, 255, 255, 0.7)',
  'dots-active': '#FFFFFF',
} as const satisfies Record<string, Color>;

/** Текст и иконки (§12.1). */
export const textColors = {
  /** Заголовки экранов, «Профиль», имя, заголовки строк. */
  'text-strong': '#182232',
  /** Строки списков, цены, поставщик, заголовок шторки. */
  'text-primary': '#202A36',
  /** Подписи плиток. */
  'text-tile': '#111827',
  /** Описание, InfoCard. */
  'text-body': '#2B3440',
  /** Неактивный таб. */
  'text-muted-strong': '#52606F',
  /** Подзаголовки строк, курс. */
  'text-muted': '#7D8997',
  /** Надзаголовок «Личный кабинет», KZT. */
  'text-muted-2': '#74808F',
  /** Название товара, чип-лейбл, пустое состояние, подзаголовок шторки, URL. */
  'text-subtle': '#8A949B',
  'text-placeholder': '#AAB2BB',
  'icon-nav': '#353E4C',
  'icon-muted': '#9AA5AA',
  'icon-search': '#A2ACB0',
  'icon-chevron': '#98A3AF',
} as const satisfies Record<string, Color>;

/** Токены второй партии, 9305–9322 (§12.1). */
export const secondBatchColors = {
  /** Активное сердце везде [9321/9322]. */
  favorite: '#FE4F78',
  /** Чип «Оплачен»: фон. */
  'success-bg': '#DEF2ED',
  /** Чип «Оплачен»: текст и иконка. */
  'success-fg': '#13835A',
  /** «Отменить подписку»: фон. */
  'btn-neutral-bg': '#E3EAF3',
  /** «Отменить подписку»: текст. */
  'btn-neutral-fg': '#778391',
  /** NoteCard: рамка (фон — `--gradient-note`). */
  'note-border': '#E7EAEF',
  /** NoteCard: текст. */
  'note-fg': '#526173',
  /** Строки «Настроек»: лейбл. */
  'text-label': '#778493',
  /** Строки «Настроек»: значение. */
  'text-value': '#263244',
  /** «/мес». */
  'text-per-period': '#798594',
  /**
   * Разделители строк «Настроек» — полупрозрачные, повторяют градиент SubscriptionCard под
   * собой: 9305, линия 173,5 на x 60 / 350 — #E8ECF0 / #E5EAF0, линия 326,5 — #E4E9F1 /
   * #E0E7F0 (фон минус линия везде ≈ 19, 16, 14). Сплошной `#E8ECF1` из PLAN совпадал только
   * в левом верхнем углу. Цвет — как у теней (20, 40, 80), Δ ≤ 1. [уточнить] PLAN §12.1.
   */
  'divider-settings': 'rgba(20, 40, 80, 0.08)',
  /** Разделители шторки сортировки. */
  'divider-sheet': '#E3E5EA',
  /** FAQ: фон карточки. */
  'faq-card-bg': '#FCFDFD',
  /** FAQ: ответ и маркеры списка (шеврон — `accent`). */
  'text-answer': '#657284',
  /** FilterCard: заголовок (фон — `--gradient-filter-card`). */
  'text-filter-title': '#1E2A38',
  /** FilterCard: подзаголовок. */
  'text-filter-sub': '#798693',
  /** Чипы шторки категорий: текст (фон и кайма — `recipe-choice-chip`). */
  'choice-chip-fg': '#1F2C3A',
  /** «Можно выбрать несколько». */
  'sheet-subtitle': '#8793A0',
  /**
   * Контур сердца. Плейсхолдер аватара — `--gradient-avatar-placeholder`, иконка `store`
   * в нём — `text-primary` (`#202A36`).
   */
  'heart-icon': '#1D2A38',
  /** Бейдж −33%: текст. */
  'discount-lime-fg': '#1F2B37',
  /** Бейдж −60…−87%: текст. */
  'discount-red-fg': '#FFFFFF',
  /** Цена [9318]. */
  'price-fg': '#192433',
  /**
   * Старая цена, ≈ (глиф `#7F8790` на фоне), зачёркивание ≈2px — в `type-price-old` [9318].
   */
  'price-old': 'rgba(82, 96, 111, 0.7)',
  /** Радио сортировки выкл.: кольцо 2px [9320]. */
  'radio-off': '#AAB2BB',
  /** Радио сортировки вкл.: кольцо ≈7px, центр Ø≈7,5 цвета фона [9320]. */
  'radio-on': '#1684FF',
} as const satisfies Record<string, Color>;

/**
 * Токены режима без доступа, 9325–9328 (§12.1). Фон SubscribeCard — тот же
 * `--gradient-notice`. Замок, размытие и вуаль сетки измерены на 9325/9328, но
 * не используются [решение 5] — токенов для них нет.
 */
export const noAccessColors = {
  /** SubscribeCard: заголовок [9326]. */
  'subscribe-title': '#172131',
  /** SubscribeCard: текст [9326]. */
  'subscribe-text': '#303946',
  /**
   * Карточка «Горячие предложения». Лёгкое затемнение сверху (`#F7F6F3`) —
   * `--gradient-hot-card`.
   */
  'hot-card-bg': '#FDFDFE',
  /** Кнопка ♡ Ø30 в карусели; вместе с `backdrop-blur-fav-glass`. */
  'fav-glass-bg': 'rgba(255, 255, 255, 0.72)',
  /** Чип «Неактивен»: фон [9327]. */
  'chip-inactive-bg': '#EDF0F4',
  /** Чип «Неактивен»: текст [9327]. */
  'chip-inactive-fg': '#697687',
  /** Абзац и плашка в «Настройках» без доступа [9327]. */
  'text-state-desc': '#627082',
} as const satisfies Record<string, Color>;

/**
 * Цвета из описаний компонентов §12.6, которых нет в таблицах §12.1. Токен нужен, чтобы
 * компонент и `icons` в sizes.ts брали значение из одного места.
 */
export const componentColors = {
  /** Стрелка IconButton 42 в ScreenHeader C («Настройки», FAQ) [9305, 9306]. */
  'icon-button-42': '#233044',
} as const satisfies Record<string, Color>;

/** Все цвета одним словарём: ключ — имя токена из PLAN, в CSS — `--color-<ключ>`. */
export const colors = {
  ...baseColors,
  ...brandColors,
  ...surfaceColors,
  ...textColors,
  ...secondBatchColors,
  ...noAccessColors,
  ...componentColors,
} as const;

export type ColorToken = keyof typeof colors;

/**
 * Альтернативные замеры из скобок PLAN §12.1 — для сверки оверлеем. В CSS не попадают:
 * токен один, альтернативы — повод перемерить, а не второй цвет.
 */
export const colorAlternatives = {
  'text-strong': ['#1A2433'],
  'text-primary': ['#1F2A37'],
  /** `#303946` — в InfoCard. */
  'text-body': ['#303946'],
  /** `#768394` — курс. */
  'text-muted': ['#768394'],
  'text-subtle': ['#89939A', '#8A8D98'],
  /** Глиф старой цены на фоне. */
  'price-old': ['#7F8790'],
} as const satisfies Partial<Record<ColorToken, readonly Color[]>>;
