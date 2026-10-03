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
  /** Чёрный курсор поля поиска (решение заказчика 03.10.2026, PLAN §6.5.12). */
  black: '#000000',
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
  // `heart-btn-bg` (§12.1, белый α 0,9) удалён: по замеру это стекло `heart-btn-glass` (gradients).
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
   * Старая цена: глиф `#7F8790` на фоне #E4E8EF [9318], зачёркивание — `price-old-strike`.
   * Замер: глиф и линия — одна основа rgb(84, 93, 103), глиф α 0,70. PLAN ≈`rgba(82,96,111,.7)`
   * давал глиф синее на 5 уровней (#7E8995). [уточнить] PLAN §12.1.
   */
  'price-old': 'rgba(84, 93, 103, 0.7)',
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
  // `fav-glass-bg` (§12.1, белый α 0,72 + blur) удалён: в карусели то же стекло `heart-btn-glass`,
  // размытия фото сквозь круг нет [9326].
  /** Чип «Неактивен»: фон [9327]. */
  'chip-inactive-bg': '#EDF0F4',
  /** Чип «Неактивен»: текст [9327]. */
  'chip-inactive-fg': '#697687',
  /** Абзац и плашка в «Настройках» без доступа [9327]. */
  'text-state-desc': '#627082',
} as const satisfies Record<string, Color>;

/**
 * Токены третьей партии, 9440–9468 (этап 6, §12.1): шторки отмены подписки, выбранный фильтр,
 * блоки главной. Замеры — по sRGB-эталонам, координаты — в комментариях компонентов.
 */
export const thirdBatchColors = {
  /**
   * Зелёная кнопка шторок отмены — «👉 ОСТАВИТЬ ДОСТУП» [9441], «Готово» [9443] (заливка
   * #168A5A ровная) — и галочка в круге [9443]. Не `success-fg` чипа «Оплачен» (#13835A).
   */
  success: '#168A5A',
  /** Абзац шторки «⚠️ Уверены, что хотите уйти?» [9441: #59687A во всех пяти строках]. */
  'sheet-text': '#59687A',
  /** Абзац шторки «Автопродление отключено» [9443: #667486]. */
  'sheet-note': '#667486',
  /**
   * «Всё равно отменить» [9441]: заливка #E7EDF3 у низа кнопки (выше её затеняет свечение
   * зелёной кнопки) — светлее `btn-neutral-bg` «Отменить подписку» (#E3EAF3) на 3–4 уровня.
   */
  'btn-neutral-sheet-bg': '#E7EDF3',
  /**
   * «Сбросить» в шапке шторки «Категории» [9445]: заливка #E6EFF9 (пилюля 276,67–371 ×
   * 205,33–241,33, заливка ровная), кайма 1 px #C9E0FA; текст — `accent`.
   */
  'reset-pill-bg': '#E6EFF9',
  'reset-pill-border': '#C9E0FA',
  /**
   * Заголовок и шеврон блока «ТОП поставщики недели» без доступа [9453]: «поставщики недели»
   * и шеврон — #93989E (у доступного блока — `text-primary`, как «товары недели» [9451]).
   */
  'home-section-muted': '#93989E',
} as const satisfies Record<string, Color>;

/**
 * Цвета из описаний компонентов §12.6, которых нет в таблицах §12.1. Токен нужен, чтобы
 * компонент и `icons` в sizes.ts брали значение из одного места.
 */
export const componentColors = {
  /** Стрелка IconButton 42 в ScreenHeader C («Настройки», FAQ) [9305, 9306]. */
  'icon-button-42': '#233044',
} as const satisfies Record<string, Color>;

/**
 * Цвета по замерам компонентов этапа 2.2, которых нет в таблицах §12.1: рамки и линии фаски
 * вне белого `bevel`, цвета текста и иконок, отличные от ближайшего токена. У каждого — скрины
 * замера (координаты — в комментариях компонентов). [уточнить] PLAN §12.1.
 */
export const measuredColors = {
  /**
   * Лупа обычного SearchField — на всех пяти скринах темнее `icon-search` (#A2ACB0 остаётся
   * у hero): 9297, 9299, 9295, 9321, 9322.
   */
  'icon-search-field': '#98A2AA',
  /**
   * LabelChip «ОПИСАНИЕ» / «ПОСТАВЩИК» [9302], замер точный на обеих метках — альтернатива
   * `text-subtle` из скобок §12.1 (`colorAlternatives`), а не основной #8A949B.
   */
  'label-chip-fg': '#8A8D98',
  /**
   * Абзац InfoCard [9294] — §12.1 даёт его в скобках у `text-body` («`#303946` — в InfoCard»);
   * то же значение, что `subscribe-text`.
   */
  'text-body-notice': '#303946',
  /** Цифра счётчика на неактивном табе SegmentedTabs — на 9 уровней светлее `accent` по R [9295, 9321, 9322]. */
  'counter-tab-fg': '#1F86FE',
  /** Строка курса CurrencyCard [9296 (36; 276)]; в §12.1 — в скобках у `text-muted`. */
  'rate-fg': '#768394',
  /**
   * Зачёркивание старой цены [9318]: линия #878F98 на фоне #E4E8EF, пересечение с глифом
   * #666F79 — та же основа, что у `price-old`, α 0,64. PLAN даёт только «≈2px».
   */
  'price-old-strike': 'rgba(84, 93, 103, 0.64)',
  /** Линия фаски BottomNav — темнее `bevel-line` #EEF1F6: #E6EBF1…#E2E8F1 [9295]. */
  'nav-bevel-line': '#E4EAF2',
  /** Линия фаски неактивного таба SegmentedTabs [9295: 128,33–129,33] — темнее `bevel-line`. */
  'tab-inactive-bevel-line': '#DCE9F6',
  /**
   * Линия фаски на стекле ♡ (FavoriteButton photo/glass) — темнее стекла, а не светлее, как
   * `bevel-line` на белом: 9300 #E6EEF3 → #DEE4E8, 9319 #DBE1E6 → #D5D8DC, 9326 #DFE7EE →
   * #D8DCE2 — везде ≈×0,96, то есть чёрный α 0,045.
   */
  'glass-bevel-line': 'rgba(0, 0, 0, 0.045)',
  /**
   * Нижний край развёрнутого синего хедера [9294]: строка 1 px #0979F2 на `brand-blue` — чёрный
   * α 0,045. На свёрнутой полосе [9325] её нет — AppHeader гасит её по прокрутке.
   */
  'hero-edge': 'rgba(0, 0, 0, 0.045)',
  /**
   * Рамка 1 px всех аватаров поставщика [9314, 9316, 9317, 9322]: #F7F7F8–#F8F8F9 поверх фото,
   * плейсхолдера и тени — не белый `bevel` и не `border-photo`.
   */
  'supplier-avatar-border': '#F7F7F8',
  /**
   * Рамка карточек страницы товара (SectionCard, SupplierActionsCard, PriceCard) — белый α 0,3,
   * а не белый: строка под линией фаски #F8F9F9 [9302, 9317].
   */
  'section-border': 'rgba(255, 255, 255, 0.3)',
  /**
   * Линия фаски карточек страницы товара — темнее `bevel-line`: 9302 #EAEDF2 на заливке #F6F8F9,
   * «Поставщик» #E8EBF0 на #F4F6F8. С `bevel-line` перепад ниже порога границ.
   */
  'section-bevel-line': '#E9ECF1',
  /** Линия фаски PriceCard [9302: 235,67–236,67 на заливке #F1F3F5]. */
  'price-card-bevel-line': '#E5E9EE',
  /**
   * Рамка кнопки SupplierAction — белый α 0,7 [9302 верх #FEFEFF над #EFF4FA; 9317 верх #FDFDFE,
   * левый край #FAFCFD над #F7F9FB…#F9FAFD].
   */
  'supplier-action-border': 'rgba(255, 255, 255, 0.7)',
  /** Шапка поставщика: линия фаски снизу [9317: 237–238 #E9EDF1–#EAEDF2]. */
  'supplier-header-bevel-line': '#E9EDF1',
  /** Шапка поставщика: нижняя рамка [9317: 238–239 #F7F9F9] — не белая, как у `bevel`. */
  'supplier-header-border-bottom': '#F7F9F9',
  /**
   * Шторка: рамка 1 px по верху и бокам — непрозрачная, одинаковая на 9303, 9320, 9315 (верх
   * #FAFBFB–#FBFCFC, бока #FBFCFC–#FCFCFD) при разной заливке под ней.
   */
  'sheet-border': '#FBFCFC',
  /** Шторка: светлая строка 1 px под верхней рамкой (#FEFEFE на всех трёх шторках). */
  'sheet-highlight': '#FEFEFE',
  /**
   * Край карусели «Горячих» гаснет там, где за ним скрыт контент: маска α 0,35 у края, полностью
   * видно с 36 px [9326: цена 4-й карточки #202A37 → #A9ADB1 у x 369] (утилита `mask-carousel-edge`).
   */
  'carousel-edge-fade': 'rgba(0, 0, 0, 0.35)',
} as const satisfies Record<string, Color>;

/** Все цвета одним словарём: ключ — имя токена из PLAN, в CSS — `--color-<ключ>`. */
export const colors = {
  ...baseColors,
  ...brandColors,
  ...surfaceColors,
  ...textColors,
  ...secondBatchColors,
  ...noAccessColors,
  ...thirdBatchColors,
  ...componentColors,
  ...measuredColors,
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
