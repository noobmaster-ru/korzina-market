// Типографика (PLAN §12.3): системный шрифт и стили текста. В CSS стиль — утилита
// `type-<имя>` (размер, вес, line-height, трекинг, регистр, зачёркивание), цвет задаётся
// отдельно (`text-<цвет>`), обрезка строк — `truncate` / `line-clamp-N` по полю `clamp`.
// Отступы §12.5 заданы до верха прописной (cap) — для них утилита `trim-cap`.
//
// «Что рисуем» и «чем компенсируем стенд» разнесены (PLAN §12.3, «Замеры этапа 2»):
// - здесь — значения продукта: вес и трекинг PLAN, размер и lh — PLAN или замер высоты cap
//   (геометрия, не рендер); замер «эталон уже / светлее PLAN» (ширина меньше, вес ниже) тоже
//   остаётся здесь с [уточнить] — плотный рендер WebKit его не объясняет;
// - компенсация рендера Chrome на macOS ↔ WebKit на iOS (эталоны сняты в Telegram WKWebView: текст
//   шире на 1,7–3,4 % и плотнее при той же высоте глифов) — только на стенде: packages/ui/src/
//   styles.css под `[data-render-calibration="chrome-mac"]` перекрывает кегль, вес или трекинг
//   утилиты `type-<стиль>` правилом по её классу. Приложение (@tema/ui/tailwind.css) получает
//   значения отсюда.
// Окончательная проверка — на iPhone (§18.2).

import type { ColorToken } from './colors.ts';

/**
 * Системный стек — ширины совпадают с SF Pro с точностью 1–2%, загрузка 0 байт. На Android
 * получится Roboto, на Windows — Segoe UI. Опционально Inter woff2 [уточнить].
 */
export const fontFamily = {
  sans: ['-apple-system', 'BlinkMacSystemFont', 'system-ui', 'Roboto', '"Segoe UI"', 'sans-serif'],
} as const;

/** `text-box: trim-both cap alphabetic` (iOS 18.2+, Chrome 133+) — утилита `trim-cap`. */
export const capTrim = 'trim-both cap alphabetic';

/**
 * line-height для стилей, у которых PLAN его не указал (большинство стилей второй партии,
 * `micro`) [уточнить]: самое частое значение первой таблицы §12.3.
 */
export const DEFAULT_LINE_HEIGHT = 1.2;

export interface TextClamp {
  /** Максимум строк; `undefined` — переносится без ограничения. */
  readonly lines?: number;
  /** Обрезка многоточием. */
  readonly ellipsis?: boolean;
  /** Уточнение из PLAN. */
  readonly note?: string;
}

export interface TypeStyle {
  /** Размер, CSS px. */
  readonly size: number;
  readonly weight: 500 | 600 | 700 | 800 | 900;
  /** Число — множитель, строка — px. */
  readonly lineHeight: number | `${number}px`;
  /** true — PLAN lh не задаёт, взят `DEFAULT_LINE_HEIGHT` [уточнить]. */
  readonly lineHeightAssumed?: true;
  /** Трекинг из определения стиля (PLAN или замер «эталон уже»). Компенсацию рендера сюда не кладём. */
  readonly letterSpacing?: `${number}em` | `${number}px`;
  readonly uppercase?: true;
  /** Зачёркивание (`price-old`). */
  readonly lineThrough?: { readonly thickness: number };
  /** Вес акцентной части (`list-lg`: «акцент 800») — утилита `type-<имя>-accent`. */
  readonly accentWeight?: 800;
  /** Цвета по PLAN: первый — основной, остальные — варианты по месту. */
  readonly colors: readonly ColorToken[];
  readonly clamp?: TextClamp;
  /** Выравнивание, если PLAN его задаёт (в утилиту не входит). */
  readonly align?: 'center';
  /** Где используется / пример из PLAN. */
  readonly example: string;
}

const assumed = { lineHeight: DEFAULT_LINE_HEIGHT, lineHeightAssumed: true } as const;

/** Стили первой таблицы §12.3. */
export const typeStyles = {
  /**
   * Вес — PLAN 800. Замер 9296: ширина «Профиль» 148,67 — у 900 в Chrome 148,33 (+0,13 трекинга —
   * 149), у 800 — 144,33; эталон шире и плотнее — это компенсация рендера, на стенде 900 / 0,13
   * (packages/ui/src/styles.css). [уточнить] на iPhone (§18.2).
   */
  display: {
    size: 32,
    weight: 800,
    lineHeight: 1.1,
    colors: ['text-strong'],
    clamp: { lines: 1 },
    example: '«Профиль»',
  },
  'title-xl': {
    size: 23,
    weight: 900,
    lineHeight: '24px',
    colors: ['text-strong', 'text-primary'],
    // Строки эталона шире при cap 16 (как у 23 px): «Контакты поставщика» 270 против 262,67
    // [9303], имя в ProfileCard [9296] — компенсация рендера, на стенде трекинг.
    clamp: { note: 'имя — 1 строка + …; заголовок шторки переносится [9320]' },
    example: 'имя, заголовок шторки',
  },
  /**
   * Замер 9300, 9318, 9314, 9299: текст на 2,5 % шире, чем у 22 px в Chrome («Блузки и рубашки»
   * 206,67 против 202, «Поставщики» 144 против 140,33), cap 15,67 — 22,5 px; трекинг вместо
   * кегля сверку ухудшает (9300: p95 1,37 против 0,67). PLAN 22/900. [уточнить] PLAN §12.3.
   */
  'title-lg': {
    size: 22.5,
    weight: 900,
    lineHeight: 1.15,
    colors: ['text-strong'],
    clamp: { lines: 1, ellipsis: true, note: 'до кнопки справа' },
    example: 'заголовок ScreenHeader',
  },
  /**
   * Размер — замер cap «Б» 16,0 [9299] (у 22 px в Chrome — 15,67): 22,5. Вес — PLAN 500 / акцент
   * 800 (акцент — утилита `type-list-lg-accent`); эталон плотнее — на стенде 600 / 880
   * (компенсация рендера). PLAN 22/500/25px. [уточнить] PLAN §12.3.
   */
  'list-lg': {
    size: 22.5,
    weight: 500,
    lineHeight: '25px',
    accentWeight: 800,
    colors: ['text-primary'],
    clamp: { lines: 2 },
    example: '«Костюмы», «Все товары»',
  },
  /** Эталон плотнее (InfoCard [9294]: «BAZA — это платформа» 239,0 против 235,7) — на стенде 980. */
  'title-md': {
    size: 20,
    weight: 900,
    lineHeight: 1.1,
    colors: ['text-primary'],
    clamp: { lines: 2, note: 'поставщик' },
    example: 'InfoCard, поставщик',
  },
  /** Замер 9301: «Рубашка» 83 против 80,67 у 18 px, cap 12,67 — 18,5. PLAN 18/900. [уточнить] */
  'title-sm': {
    size: 18.5,
    weight: 900,
    lineHeight: 1.15,
    colors: ['text-strong'],
    clamp: { lines: 1, ellipsis: true },
    example: 'центрированный «Рубашка»',
  },
  /**
   * Замер 9303: «telegram» 78 (у 18 px — 80,33) при том же штрихе 3,33–3,67 — 17,5. PLAN 18/900.
   * [уточнить] PLAN §12.3.
   */
  'contact-title': {
    size: 17.5,
    weight: 900,
    lineHeight: 1.2,
    colors: ['text-primary'],
    clamp: { lines: 1 },
    example: '«telegram»',
  },
  /**
   * PriceCard [9301]: строка шире на 2 % при той же высоте цифр — на стенде трекинг 0,25.
   * Шаг строк 31 — замер 9444: «Доступ / активен» на месте цены переносится, x-высота строк с
   * 121,33 и 152,33. У однострочной цены lh не виден (`trim-cap`). PLAN lh 1 — [уточнить].
   */
  'price-lg': {
    size: 30,
    weight: 900,
    lineHeight: '31px',
    colors: ['text-primary'],
    example: '«1 700 ₽»',
  },
  /** ProductCard [9300, 9318]: цифры уезжают ≈0,17 на знак — на стенде трекинг 0,17. */
  price: {
    size: 24,
    weight: 900,
    lineHeight: 1,
    colors: ['text-primary'],
    example: '«1 700 ₽»',
  },
  /**
   * PLAN 18/500. Замер 9297, 9295, 9294: высота «П» 13 — это 18 px, но глифы на 2 % шире
   * («Поиск» 53,33 против 52, «Найти в избранном» 168,67 против 165,33) — компенсация рендера,
   * на стенде 18,33.
   */
  input: {
    size: 18,
    weight: 500,
    lineHeight: 1.2,
    colors: ['text-placeholder'],
    clamp: { lines: 1 },
    example: '«Поиск»',
  },
  /**
   * Эталон шире и плотнее при той же cap (InfoCard [9294]: «Все заказы, оплата и доставка» 241,0,
   * у 500 в Chrome — 236,6, у 590 — 241,4; описание [9302] шире на 1,8 %) — на стенде 590.
   */
  body: {
    size: 16,
    weight: 500,
    lineHeight: 1.19,
    colors: ['text-body', 'text-subtle'],
    example: 'описание, InfoCard, пустое состояние, подзаголовок шторки (subtle)',
  },
  /**
   * PLAN 16/800. Замер 9303: URL 192,67 (у 16/800 в Chrome — 181,67), штрих 3–3,33 (у 800 —
   * 2,67) — эталон шире и плотнее, на стенде 16,5/900. Разница 6 % — больше разброса рендера
   * (1,7–3,4 %) [уточнить] на iPhone (§18.2).
   */
  'contact-value': {
    size: 16,
    weight: 800,
    lineHeight: 1.2,
    colors: ['text-subtle'],
    clamp: { lines: 1, ellipsis: true },
    example: '`https://t.me/…`',
  },
  /**
   * ProductCard [9318]: «Мужской костюм» шире на 5 при той же высоте глифов (≈0,33 на знак) — на
   * стенде трекинг 0,33; без него в Chrome расходятся переносы [9321].
   */
  'product-name': {
    size: 16,
    weight: 700,
    lineHeight: '17px',
    colors: ['text-subtle'],
    clamp: { lines: 2, ellipsis: true, note: '[9318, 9321]' },
    example: '«Рубашка»',
  },
  /** [9296]: «Настройки» 91,33 против 89,67 у 16/900 в Chrome — на стенде трекинг 0,2. */
  'row-title': {
    size: 16,
    weight: 900,
    lineHeight: 1.2,
    colors: ['text-strong'],
    clamp: { lines: 1 },
    example: '«Настройки»',
  },
  /**
   * Замер 9295: «Товары» 60,33 против 59 у 15 px, «Поставщики» 100,33 против 98, cap выше —
   * 15,33. PLAN 15/900. [уточнить] PLAN §12.3.
   */
  tab: {
    size: 15.33,
    weight: 900,
    lineHeight: 1,
    colors: ['on-accent', 'text-muted-strong'],
    example: '«Товары»',
  },
  /** [9302]: «Контакты» 76,67 против 74 в Chrome при той же cap — на стенде трекинг 0,3. */
  'button-2l': {
    size: 14.7,
    weight: 900,
    lineHeight: 1,
    colors: ['text-primary'],
    clamp: { lines: 2, note: '`min-width:0; overflow-wrap:anywhere`' },
    example: '«Контакты / поставщика»',
  },
  /**
   * Эталон плотнее («Новый Год» [9297]: глифы 78,67 и заливка 3928 device px, у 800 в Chrome — 77,33
   * и 3500) — на стенде 850. На главной размер масштабируется с плиткой (`cqw`, CategoryTile).
   */
  tile: {
    size: 14,
    weight: 800,
    lineHeight: 1.05,
    colors: ['text-tile'],
    clamp: { lines: 2, ellipsis: true },
    example: '«Поставщики»',
  },
  /** [9296]: «Валюта товаров» 120,33 против 118 у 14/900 в Chrome — на стенде трекинг 0,18. */
  'card-title-sm': {
    size: 14,
    weight: 900,
    lineHeight: 1.2,
    colors: ['text-strong'],
    clamp: { lines: 1 },
    example: '«Валюта товаров»',
  },
  /**
   * Замер 9302 («ОПИСАНИЕ», «ПОСТАВЩИК»): cap «П» 8,5 (у 13 px — 9,2) — размер 12; ширина глифов
   * 75 и 86,33 (у 13/800 +0.05em — 83 и 95) — трекинг 0,15 px (эталон уже PLAN — замер, не
   * рендер). Вес — PLAN 800; штрих эталона 2,33–2,67 (у 800 — 2) — на стенде 900.
   * PLAN 13/800/1 +0.05em UPPER. [уточнить] PLAN §12.3.
   */
  'label-caps': {
    size: 12,
    weight: 800,
    lineHeight: 1,
    letterSpacing: '0.15px',
    uppercase: true,
    /** Замер 9302: #8A8D98 (`label-chip-fg`); в PLAN было subtle. */
    colors: ['label-chip-fg'],
    example: '«ОПИСАНИЕ»',
  },
  /**
   * Вес — PLAN 800. Замер 9296: «Личный кабинет» 121,33; у 13/800 в Chrome — 113, у 13/900 +0,45
   * трекинга совпали все квантили в пределах 0,33 px — на стенде 900 / 0,45 (компенсация рендера).
   * [уточнить] на iPhone (§18.2).
   */
  overline: {
    size: 13,
    weight: 800,
    lineHeight: 1.2,
    colors: ['text-muted-2'],
    example: '«Личный кабинет»',
  },
  'row-subtitle': {
    size: 13,
    weight: 700,
    lineHeight: 1.2,
    colors: ['text-muted'],
    clamp: { lines: 1, ellipsis: true },
    example: '«Подписка и управление доступом»',
  },
  /**
   * Счётчик в табе «Избранного» (`counter` PLAN 13/900 — одно значение на оба места). Замер 9295:
   * высота «0» 8,97 (у nav-badge 11 — 8,03, ×1,117 → 12,3), ширина глифа 7,46 (×1,09 → 12,0) — 12.
   * [уточнить] PLAN §12.3.
   */
  'counter-tab': {
    size: 12,
    weight: 900,
    lineHeight: 1,
    colors: ['accent', 'counter-tab-fg'],
    example: '«0», «2» в табе',
  },
  /**
   * Счётчик у сердца в синем хедере (`counter` PLAN 13/900). Замер 9294: высота «0» 10,33
   * (≈14,2), ширина 8,33 (≈13,7) — 14. [уточнить] PLAN §12.3.
   */
  'counter-hero': {
    size: 14,
    weight: 900,
    lineHeight: 1,
    colors: ['hero-counter-fg'],
    example: '«0» в хедере',
  },
  /**
   * Hot в сетке. Замер 9300: «Hot» — глифы 23,67, cap 9,33; у 13 px — 22,67 и 9,0 (эталон крупнее
   * в 1,04). PLAN 13/900. [уточнить] PLAN §12.3.
   */
  hot: {
    size: 13.5,
    weight: 900,
    lineHeight: 1,
    colors: ['white'],
    example: '«Hot»',
  },
  /** Малый Hot в карусели «Горячих» [9326]: cap 7,67 (у 11 px — 7,75); в PLAN стиля нет [уточнить]. */
  'hot-sm': {
    size: 11,
    weight: 900,
    lineHeight: 1,
    colors: ['white'],
    example: '«Hot» в карусели',
  },
  'caption-sm': {
    size: 12,
    weight: 700,
    lineHeight: 1.2,
    colors: ['text-muted'],
    example: '«Цены каталога»',
  },
  /**
   * Замер 9294 («ВАЖНО!»): ширина глифов 52,33 (у 12/800 — 52,4 с полями глифов, у 12/900 +0.04em —
   * 56,4), cap «В» 8,33 — 12/800 без трекинга. PLAN 12/900/1 +0.04em UPPER. [уточнить] PLAN §12.3.
   */
  'caption-caps': {
    size: 12,
    weight: 800,
    lineHeight: 1,
    uppercase: true,
    colors: ['important-fg'],
    example: '«ВАЖНО!»',
  },
  /**
   * `micro` в PLAN — два варианта: 11/800 (чипы) и 11/900 UPPER (сегмент, `micro-caps`). Чипы
   * [9296]: «@noobmaster_rus» 106,8 против 103,3 в Chrome — на стенде трекинг 0,25.
   */
  micro: {
    size: 11,
    weight: 800,
    ...assumed,
    colors: ['chip-fg'],
    clamp: { lines: 1, ellipsis: true },
    example: '«@username» (чипы)',
  },
  /** Сегмент RUB / KZT [9296]: «RUB» 24 против 23 у 11/900 в Chrome — на стенде трекинг 0,5. */
  'micro-caps': {
    size: 11,
    weight: 900,
    ...assumed,
    uppercase: true,
    colors: ['accent-text'],
    clamp: { lines: 1, ellipsis: true },
    example: '«RUB» (сегмент)',
  },
  'nav-badge': {
    size: 11,
    weight: 900,
    lineHeight: 1,
    colors: ['white'],
    example: 'счётчик на сердце нав-бара',
  },
  rate: {
    size: 10.5,
    weight: 800,
    lineHeight: 1.2,
    /** Замер 9296: #768394 (`rate-fg`); в PLAN было muted. */
    colors: ['rate-fg'],
    example: '«1 ₽ = 5,94 ₸»',
  },
} as const satisfies Record<string, TypeStyle>;

/** Стили второй партии (§12.3) и режима без доступа. */
export const secondBatchTypeStyles = {
  /**
   * Трекинг −0,017em — замер 9305/9306 («эталон уже», не рендер): «Настройки» 151,67 против 155,33
   * у 28 px в Chrome, «FAQ» 52,67 против 53,67 при той же cap 20 (кегль 27,33 даёт cap 19,33 и
   * сверку хуже). В PLAN трекинга нет. [уточнить] PLAN §12.3.
   */
  'title-page': {
    size: 28,
    weight: 900,
    ...assumed,
    letterSpacing: '-0.017em',
    colors: ['text-strong'],
    clamp: { lines: 1 },
    align: 'center',
    example: '«Настройки», «FAQ»',
  },
  /**
   * PLAN 14/800/19px. Замер 9306: строки на 1,3 % шире 14 px в Chrome (325,67 против 321,67;
   * вторая — 74,33 против 73,33) — компенсация рендера, на стенде 14,17.
   */
  'page-subtitle': {
    size: 14,
    weight: 800,
    lineHeight: '19px',
    colors: ['text-muted-2'],
    align: 'center',
    example: 'подзаголовок FAQ',
  },
  /**
   * Замер 9305: по ширине «Подписка BAZA» (36–138,67) — 12,5/800 (квантили в пределах 0,67 px);
   * тексты «Настроек» на 9305/9327 ≈0,96 от §12.3. PLAN 13/700–800. [уточнить] PLAN §12.3.
   */
  'caption-label': {
    size: 12.5,
    weight: 800,
    ...assumed,
    colors: ['text-muted-2'],
    example: '«Подписка BAZA»',
  },
  'per-period': {
    size: 14,
    weight: 800,
    ...assumed,
    colors: ['text-per-period'],
    example: '«/мес» (цена — price-lg)',
  },
  /**
   * Замер 9305 («Оплачен»): cap 8, как у «Неактивен» 11/800 [9327] (у 12 px — 8,5) — 11/800, то же,
   * что `chip-sm`; StatusChip рисует оба статуса `type-chip-sm`. Ширина 52 против 50,4 у 11/800
   * в Chrome — на стенде трекинг 0,25. PLAN 12/800. [уточнить] PLAN §12.3.
   */
  status: {
    size: 11,
    weight: 800,
    ...assumed,
    colors: ['success-fg'],
    example: '«Оплачен»',
  },
  /** Замер 9305: по ширине «Осталось» (59,67–121,33) — 12,5. PLAN 13/800/16px. [уточнить] */
  'row-label': {
    size: 12.5,
    weight: 800,
    lineHeight: '16px',
    colors: ['text-label'],
    example: 'строки «Настроек»: лейбл',
  },
  /** Замер 9305: по ширине «Включено» (283–354) — 13,4. PLAN 14/900/16px. [уточнить] */
  'row-value': {
    size: 13.4,
    weight: 900,
    lineHeight: '16px',
    colors: ['text-value'],
    example: 'строки «Настроек»: значение',
  },
  /**
   * Замер 9305: «Отменить подписку» — глиф 131 (у 13/800 в Chrome — 135,7), cap 11 — 12,55.
   * PLAN 13/800. [уточнить] PLAN §12.3.
   */
  'btn-sm': {
    size: 12.55,
    weight: 800,
    ...assumed,
    colors: ['btn-neutral-fg'],
    example: '«Отменить подписку»',
  },
  /**
   * Замер 9305: по границам слов — 13,4 («Отмена отключает будущие» 62,67–257,33; у 13/700 — до
   * 251). PLAN 13/700/17px. [уточнить] PLAN §12.3.
   */
  note: {
    size: 13.4,
    weight: 700,
    lineHeight: '17px',
    colors: ['note-fg'],
    example: 'NoteCard',
  },
  /** [9306]: «Как оформить заказ?» 162,33 против 159 у 14/900 в Chrome — на стенде трекинг 0,2. */
  'faq-q': {
    size: 14,
    weight: 900,
    lineHeight: '18px',
    colors: ['text-primary'],
    example: 'вопрос FAQ',
  },
  /** В маркированном списке lh ≈19,6 (`faqListLineHeight`). */
  'faq-a': {
    size: 14,
    weight: 500,
    lineHeight: '19px',
    colors: ['text-answer'],
    example: 'ответ FAQ',
  },
  /**
   * Замер 9314 («Категории»): cap «К» 8,6 (у 14 px — 9,9), ширина 67,33 (у 14/900 — 77, у 12/900 —
   * 66,33; остаток — трекинг 0,12 на стенде) — 12/900. PLAN 14/900. [уточнить] PLAN §12.3.
   */
  'filter-chip-label': {
    size: 12,
    weight: 900,
    lineHeight: 1,
    colors: ['accent'],
    example: 'чип «Категории», обычный регистр',
  },
  /**
   * PLAN 13/800/15px. Замер 9314: штрих 2,67–3 (у 800 — 2,33), ширина «Показаны все поставщики»
   * 189,67 и «каталога» 62,33 — у 13/800 в Chrome 182 и 59,33, у 13/900 185,67 и 61: эталон шире
   * и плотнее — на стенде 13,33/900 (компенсация рендера). [уточнить] на iPhone (§18.2).
   */
  'filter-sub': {
    size: 13,
    weight: 800,
    lineHeight: '15px',
    colors: ['text-filter-sub'],
    example: '«Показаны все поставщики каталога» (заголовок — title-md)',
  },
  /**
   * Замер 9314: «Фильтры» — глиф 68,67 (у 15/900 в Chrome — 71,8), cap 12,33 — 14,4. PLAN 15/900.
   * [уточнить] PLAN §12.3.
   */
  'btn-primary': {
    size: 14.4,
    weight: 900,
    ...assumed,
    colors: ['white'],
    example: '«Фильтры»',
  },
  /**
   * PLAN 17/900/18px. Замер 9314: строки на 1,6–2 % шире 17 px в Chrome («MARELLA КБ 2Г-11» 160,33
   * против 157,33, «К Б 2А-34 Женская» 169,33 против 166,67) — на стенде 17,33.
   */
  'supplier-name': {
    size: 17,
    weight: 900,
    lineHeight: '18px',
    colors: ['text-primary'],
    clamp: { lines: 2 },
    example: 'строка поставщика: имя',
  },
  /** PLAN 14/500/17px. Замер 9314: «Прямой поставщик ТК» 156,67 против 153,67 у 14 px — на стенде 14,33. */
  'supplier-desc': {
    size: 14,
    weight: 500,
    lineHeight: '17px',
    colors: ['text-subtle'],
    clamp: { lines: 2 },
    example: 'строка поставщика: описание',
  },
  /**
   * PLAN 16/500/21px. Замер 9317: «Прямой поставщик ТК Садовод КОРПУС» 319,33 против 313,67 у 16 px
   * в Chrome — на стенде 16,33.
   */
  'supplier-page-desc': {
    size: 16,
    weight: 500,
    lineHeight: '21px',
    colors: ['text-body'],
    example: 'описание на странице поставщика (имя — title-md)',
  },
  /** Замер 9317: «Назад» — глиф 49 (у 15/900 в Chrome — 48,1), cap 10,67 — 15,33. PLAN 15/900. [уточнить] */
  'back-pill': {
    size: 15.33,
    weight: 900,
    ...assumed,
    colors: ['text-muted-strong'],
    example: '«Назад»',
  },
  /**
   * Замер 9315: cap 11, «Новый Год» 85,67, «Текстиль» 73,67 (у 17/900 cap 12 и ≈81), шаг строк 16
   * (lh ≈16 по PLAN) — 15,33/900/16px. PLAN 17/900. [уточнить] PLAN §12.3.
   */
  'choice-chip': {
    size: 15.33,
    weight: 900,
    lineHeight: '16px',
    colors: ['choice-chip-fg'],
    clamp: { lines: 2 },
    example: 'чипы категорий',
  },
  /**
   * Замер 9315 («Можно выбрать несколько»): cap ≈10 (у 15 px — 10,6) — размер 14,33; lh 18 держит
   * cap на 40,33 ниже cap заголовка. Вес — PLAN 800: глифы 205,33 и штрих 3 (у 14,33/800 в Chrome —
   * 200,33 и 2,33–2,67) — на стенде 900. PLAN 15/800. [уточнить] PLAN §12.3.
   */
  'sheet-subtitle': {
    size: 14.33,
    weight: 800,
    lineHeight: '18px',
    colors: ['sheet-subtitle'],
    example: '«Можно выбрать несколько»',
  },
  /**
   * PLAN 17/900. Замер 9320: при 17 px в Chrome строки уже на 2–2,5 % (80 / 70 / 76,33 против
   * 82 / 71,67 / 78) — на стенде 17,33.
   */
  'radio-label': {
    size: 17,
    weight: 900,
    ...assumed,
    colors: ['text-primary'],
    example: '«Дешевле / Дороже / Новинки»',
  },
  /**
   * Замер 9318: высота цифр 9,33, ширина «-33%» 38 — 13,5, как у Hot. PLAN 13/900. Вариант «13 px
   * + трекинг 0,33» даёт ту же ширину — [уточнить], какой закрепить.
   */
  discount: {
    size: 13.5,
    weight: 900,
    lineHeight: 1,
    colors: ['discount-lime-fg', 'discount-red-fg'],
    example: '«-33%» (дефис-минус U+002D, TEXTS.md)',
  },
  /**
   * Замер 9318: высота цифр 12,67–13 (у 17 px — 12,0, у 18 — 12,7), штрих цифр 2,33 (у 800 —
   * ≈2,9) — 18/600; зачёркивание 2 px (замер 321–323 при базовой линии 327,5). PLAN ≈17/800.
   * [уточнить] PLAN §12.3.
   */
  'price-old': {
    size: 18,
    weight: 600,
    ...assumed,
    lineThrough: { thickness: 2 },
    colors: ['price-old'],
    example: '«1 500 ₽»',
  },
  /**
   * Размер — замер cap «В» 15,0 [9326] (у 22 px в Chrome — 15,67): 21. Вес — PLAN 800; эталон
   * плотнее — на стенде 1000 (компенсация рендера). PLAN 22/800/23px. [уточнить] PLAN §12.3.
   */
  'subscribe-title': {
    size: 21,
    weight: 800,
    lineHeight: '23px',
    colors: ['subscribe-title'],
    example: '«Вы находитесь…» [9326]',
  },
  /** Эталон плотнее [9326] — на стенде 860. */
  'subscribe-text': {
    size: 16,
    weight: 700,
    lineHeight: '19px',
    colors: ['subscribe-text'],
    example: 'текст SubscribeCard',
  },
  /**
   * Замер 9326: «Оформить подписку» — глиф 165,67 (у 16/800 в Chrome — 168,85): эталон уже —
   * размер 15,33 (замер, не рендер). Вес — PLAN 800: штрих эталона 2,67–3 (у 800 — 2,33) —
   * на стенде 900. PLAN 16/800. [уточнить] PLAN §12.3.
   */
  cta: {
    size: 15.33,
    weight: 800,
    ...assumed,
    colors: ['white'],
    example: '«Оформить подписку»',
  },
  /** Эталон плотнее [9326]: «Горячие предложения» 223,67 против 214,7 у 19/800 — на стенде 1000. */
  'section-title': {
    size: 19,
    weight: 800,
    ...assumed,
    colors: ['text-primary'],
    example: '«Горячие предложения»',
  },
  'price-sm': {
    size: 21,
    weight: 800,
    ...assumed,
    /** Замер 9326: #202A37 — `text-primary` (#202A36, Δ1); в PLAN было `price`. */
    colors: ['text-primary'],
    example: 'цена в карусели «Горячих»',
  },
  /**
   * Трекинг −0,2 — замер 9327 («эталон уже», не рендер): «Нет активного» 154, у 22/800 в Chrome без
   * трекинга — 156,33, с −0,2 — 154, квантили в пределах 0,67 px. В PLAN трекинга нет. [уточнить]
   */
  'state-title': {
    size: 22,
    weight: 800,
    lineHeight: '23px',
    letterSpacing: '-0.2px',
    colors: ['text-strong'],
    example: '«Нет активного доступа» [9327]',
  },
  /**
   * Замер 9327: по границам слов — 13,5 («Текущий доступ к каталогу неактивен. Это не» 35,67–353,67;
   * у 14/700 — до 365). PLAN 14/700/18px. [уточнить] PLAN §12.3.
   */
  'state-desc': {
    size: 13.5,
    weight: 700,
    lineHeight: '18px',
    colors: ['text-state-desc'],
    example: 'абзац [9327]',
  },
  /**
   * Замер 9327: по ширине строк — 13,05 («Автопродление выключено. Текущий» 68,33–321,33; у 14/700 —
   * 61,33–329,67). PLAN 14/700/17px. [уточнить] PLAN §12.3.
   */
  plaque: {
    size: 13.05,
    weight: 700,
    lineHeight: '17px',
    colors: ['text-state-desc'],
    align: 'center',
    example: 'неактивная плашка [9327]',
  },
  /** [9327]: «Неактивен» 65 против 63 у 11/800 в Chrome — на стенде трекинг 0,25. */
  'chip-sm': {
    size: 11,
    weight: 800,
    ...assumed,
    colors: ['chip-inactive-fg'],
    example: '«Неактивен»',
  },
  // Стили по замерам компонентов этапа 2.2, которых нет в §12.3 [уточнить] PLAN §12.3.
  /**
   * Знак валюты в сегменте RUB / KZT [9296]: «₽» 240,67–251,33 × 233,67–245, «₸» 306–315,33 —
   * глифы 16/900 (ширина чернил 10,07 и 8,74).
   */
  'currency-symbol': {
    size: 16,
    weight: 900,
    lineHeight: 1,
    colors: ['accent-text', 'text-muted-2'],
    example: '«₽», «₸»',
  },
  /**
   * Заголовок FilterCard [9314]: «Все категории» 148,33 (у 20 px `title-md` — 145,67), cap 14,33 —
   * 20,33/900, строки 22.
   */
  'filter-title': {
    size: 20.33,
    weight: 900,
    lineHeight: '22px',
    colors: ['text-filter-title'],
    example: '«Все категории»',
  },
  /**
   * Имя поставщика в блоке «ПОСТАВЩИК» страницы товара [9302]: cap «Ж» 15,33 с краями
   * сглаживания (у 20 px `title-md` — 14,67), строка шире на 7 % — 21/900, строки 22 (как на 9317).
   */
  'supplier-block-name': {
    // К концу строки глифы эталона правее на 6 (317,33 против 311,33) — на стенде трекинг 0,27.
    size: 21,
    weight: 900,
    lineHeight: '22px',
    colors: ['text-primary'],
    clamp: { lines: 2, ellipsis: true },
    example: 'имя поставщика на странице товара',
  },
  /**
   * Имя на странице поставщика [9317]: cap 14,67 (у 20 px `title-md` — 14,1), «К Б 2А-34 Женская»
   * 207,33 (у 20,8 px — 201,33) — 21,33/900, строки 22 (§12.5 «lh 22»).
   */
  'supplier-page-name': {
    size: 21.33,
    weight: 900,
    lineHeight: '22px',
    colors: ['text-primary'],
    clamp: { lines: 2 },
    example: 'имя в SupplierHeaderCard',
  },
  /**
   * Подзаголовок шторки контактов — имя поставщика [9303], PLAN — `body` `text-subtle`
   * («подзаголовок шторки»): cap 11,33 — 16 px; ширина 220,67 против 216,33 у 16 px в Chrome —
   * на стенде 16,33. lh — как у `body` (19,04).
   */
  'sheet-subtitle-body': {
    size: 16,
    weight: 500,
    lineHeight: '19.04px',
    colors: ['text-subtle'],
    example: '«Женская и мужская одежда»',
  },
} as const satisfies Record<string, TypeStyle>;

/** Стили третьей партии, 9440–9468 (этап 6). Замеры — в JSDoc, в PLAN §12.3 — [уточнить]. */
export const thirdBatchTypeStyles = {
  /**
   * Заголовок шторок отмены [9441, 9443]: cap 18,67 (9441: 354,67 → 373,33; 9443: 480,67 →
   * 499,33), x-высота 14,33, шаг строк 29 (9441: базовые линии 373,33 / 402,33; 9443: 499,33 /
   * 528,33) — 27 px. Вес — 800: строки эталона уже, чем 900 в Chrome («Уверены, что хотите»
   * 32,33–324 — у 900 до 332,67). Цвет #182232 — `text-strong`.
   */
  'confirm-title': {
    size: 27,
    weight: 800,
    lineHeight: '29px',
    colors: ['text-strong'],
    example: '«⚠️ Уверены, что хотите уйти?» [9441], «Автопродление отключено» [9443]',
  },
  /**
   * Абзац шторки «Уверены, что хотите уйти?» [9441]: cap 10,67 (426,67 → 437,33), x-высота 8,
   * шаг 22 (базовые линии 437,33 / 459,33 / …) — 15 px. Вес — 800: у 700 в Chrome строки уже
   * эталона на 3,5 % («Отменяя подписку, вы возвращаетесь к» 20–336, у 700 — до 325) [уточнить].
   */
  'confirm-text': {
    size: 15,
    weight: 800,
    lineHeight: '22px',
    colors: ['sheet-text'],
    example: '«Отменяя подписку, вы возвращаетесь к рознице…» [9441]',
  },
  /**
   * Абзац шторки «Автопродление отключено» [9443], по центру: cap 10 (548,33 → 558,33),
   * x-высота 7,67, шаг 20 (базовые линии 558,33 / 578,33) — 14,5 px [уточнить].
   */
  'confirm-note': {
    size: 14.5,
    weight: 700,
    lineHeight: '20px',
    colors: ['sheet-note'],
    align: 'center',
    example: '«Доступ к {BRAND} сохранится до 26 октября 2026. Новых списаний не будет.» [9443]',
  },
  /**
   * Вопрос FAQ в блоке главной [9454]: cap 11,33 (160 → 171,33), шаг строк 17,67 (cap 220 →
   * 255,33 через строку) — 16 px. «Как оформить заказ?» 39,33–221,67 (182,33): у 16/900 в
   * Chrome — 178,67 (на стенде трекинг 0,2, как у `faq-q`), у 800 — 176. Крупнее вопроса экрана
   * FAQ (`faq-q` 14/900) [уточнить].
   */
  'faq-q-home': {
    size: 16,
    weight: 900,
    lineHeight: '17.67px',
    colors: ['text-primary'],
    example: '«Как оформить заказ?» в блоке FAQ главной [9454]',
  },
  /**
   * Название под ценой в карусели «ТОП товары недели» [9451]: x-высота 7, cap «Т» 9 (341 → 350),
   * шаг строк 14 (базовые линии 350 / 364) — 13 px. Вес 800: «Трикотажный» 95,33 — у 13/800 в
   * Chrome 93,97, у 700 — 91,52 (эталон шире на обычные для WebKit 1,5 %). Цвет — `text-subtle`.
   */
  'product-name-sm': {
    size: 13,
    weight: 800,
    lineHeight: '14px',
    colors: ['text-subtle'],
    clamp: { lines: 2, ellipsis: true },
    example: '«Трикотажный костюм» [9451]',
  },
} as const satisfies Record<string, TypeStyle>;

/** Все стили одним словарём: ключ — имя стиля из PLAN, в CSS — утилита `type-<ключ>`. */
export const allTypeStyles = {
  ...typeStyles,
  ...secondBatchTypeStyles,
  ...thirdBatchTypeStyles,
} as const;

export type TypeStyleName = keyof typeof allTypeStyles;

/** line-height ответа FAQ в маркированном списке, ≈ (§12.3). */
export const faqListLineHeight = '19.6px';
