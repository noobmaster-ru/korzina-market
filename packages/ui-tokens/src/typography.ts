// Типографика (PLAN §12.3): системный шрифт и стили текста. В CSS стиль — утилита
// `type-<имя>` (размер, вес, line-height, трекинг, регистр, зачёркивание), цвет задаётся
// отдельно (`text-<цвет>`), обрезка строк — `truncate` / `line-clamp-N` по полю `clamp`.
// Отступы §12.5 заданы до верха прописной (cap) — для них утилита `trim-cap`.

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
  readonly weight: 500 | 700 | 800 | 900;
  /** Число — множитель, строка — px. */
  readonly lineHeight: number | `${number}px`;
  /** true — PLAN lh не задаёт, взят `DEFAULT_LINE_HEIGHT` [уточнить]. */
  readonly lineHeightAssumed?: true;
  readonly letterSpacing?: `${number}em`;
  readonly uppercase?: true;
  /** Зачёркивание (`price-old`). */
  readonly lineThrough?: { readonly thickness: number };
  /** Вес акцентной части (`list-lg`: «акцент 800»). */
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
    clamp: { note: 'имя — 1 строка + …; заголовок шторки переносится [9320]' },
    example: 'имя, заголовок шторки',
  },
  'title-lg': {
    size: 22,
    weight: 900,
    lineHeight: 1.15,
    colors: ['text-strong'],
    clamp: { lines: 1, ellipsis: true, note: 'до кнопки справа' },
    example: 'заголовок ScreenHeader',
  },
  'list-lg': {
    size: 22,
    weight: 500,
    lineHeight: '25px',
    accentWeight: 800,
    colors: ['text-primary'],
    clamp: { lines: 2 },
    example: '«Костюмы», «Все товары»',
  },
  'title-md': {
    size: 20,
    weight: 900,
    lineHeight: 1.1,
    colors: ['text-primary'],
    clamp: { lines: 2, note: 'поставщик' },
    example: 'InfoCard, поставщик',
  },
  'title-sm': {
    size: 18,
    weight: 900,
    lineHeight: 1.15,
    colors: ['text-strong'],
    clamp: { lines: 1, ellipsis: true },
    example: 'центрированный «Рубашка»',
  },
  'contact-title': {
    size: 18,
    weight: 900,
    lineHeight: 1.2,
    colors: ['text-primary'],
    clamp: { lines: 1 },
    example: '«telegram»',
  },
  'price-lg': {
    size: 30,
    weight: 900,
    lineHeight: 1,
    colors: ['text-primary'],
    example: '«1 700 ₽»',
  },
  price: {
    size: 24,
    weight: 900,
    lineHeight: 1,
    colors: ['text-primary'],
    example: '«1 700 ₽»',
  },
  input: {
    size: 18,
    weight: 500,
    lineHeight: 1.2,
    colors: ['text-placeholder'],
    clamp: { lines: 1 },
    example: '«Поиск»',
  },
  body: {
    size: 16,
    weight: 500,
    lineHeight: 1.19,
    colors: ['text-body', 'text-subtle'],
    example: 'описание, InfoCard, пустое состояние, подзаголовок шторки (subtle)',
  },
  'contact-value': {
    size: 16,
    weight: 800,
    lineHeight: 1.2,
    colors: ['text-subtle'],
    clamp: { lines: 1, ellipsis: true },
    example: '`https://t.me/…`',
  },
  'product-name': {
    size: 16,
    weight: 700,
    lineHeight: '17px',
    colors: ['text-subtle'],
    clamp: { lines: 2, ellipsis: true, note: '[9318, 9321]' },
    example: '«Рубашка»',
  },
  'row-title': {
    size: 16,
    weight: 900,
    lineHeight: 1.2,
    colors: ['text-strong'],
    clamp: { lines: 1 },
    example: '«Настройки»',
  },
  tab: {
    size: 15,
    weight: 900,
    lineHeight: 1,
    colors: ['on-accent', 'text-muted-strong'],
    example: '«Товары»',
  },
  'button-2l': {
    size: 14.7,
    weight: 900,
    lineHeight: 1,
    colors: ['text-primary'],
    clamp: { lines: 2, note: '`min-width:0; overflow-wrap:anywhere`' },
    example: '«Контакты / поставщика»',
  },
  tile: {
    size: 14,
    weight: 800,
    lineHeight: 1.05,
    colors: ['text-tile'],
    clamp: { lines: 2, ellipsis: true },
    example: '«Поставщики»',
  },
  'card-title-sm': {
    size: 14,
    weight: 900,
    lineHeight: 1.2,
    colors: ['text-strong'],
    clamp: { lines: 1 },
    example: '«Валюта товаров»',
  },
  'label-caps': {
    size: 13,
    weight: 800,
    lineHeight: 1,
    letterSpacing: '0.05em',
    uppercase: true,
    colors: ['text-subtle'],
    example: '«ОПИСАНИЕ»',
  },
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
  counter: {
    size: 13,
    weight: 900,
    lineHeight: 1,
    colors: ['accent', 'hero-counter-fg'],
    example: '«0»',
  },
  hot: {
    size: 13,
    weight: 900,
    lineHeight: 1,
    colors: ['white'],
    example: '«Hot»',
  },
  'caption-sm': {
    size: 12,
    weight: 700,
    lineHeight: 1.2,
    colors: ['text-muted'],
    example: '«Цены каталога»',
  },
  'caption-caps': {
    size: 12,
    weight: 900,
    lineHeight: 1,
    letterSpacing: '0.04em',
    uppercase: true,
    colors: ['important-fg'],
    example: '«ВАЖНО!»',
  },
  /** `micro` в PLAN — два варианта: 11/800 (чипы) и 11/900 UPPER (сегмент, `micro-caps`). */
  micro: {
    size: 11,
    weight: 800,
    ...assumed,
    colors: ['chip-fg'],
    clamp: { lines: 1, ellipsis: true },
    example: '«@username» (чипы)',
  },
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
    colors: ['text-muted'],
    example: '«1 ₽ = 5,94 ₸»',
  },
} as const satisfies Record<string, TypeStyle>;

/** Стили второй партии (§12.3) и режима без доступа. */
export const secondBatchTypeStyles = {
  'title-page': {
    size: 28,
    weight: 900,
    ...assumed,
    colors: ['text-strong'],
    clamp: { lines: 1 },
    align: 'center',
    example: '«Настройки», «FAQ»',
  },
  'page-subtitle': {
    size: 14,
    weight: 800,
    lineHeight: '19px',
    colors: ['text-muted-2'],
    align: 'center',
    example: 'подзаголовок FAQ',
  },
  /** Вес по замеру 700–800 [уточнить]. */
  'caption-label': {
    size: 13,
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
  status: {
    size: 12,
    weight: 800,
    ...assumed,
    colors: ['success-fg'],
    example: '«Оплачен»',
  },
  'row-label': {
    size: 13,
    weight: 800,
    lineHeight: '16px',
    colors: ['text-label'],
    example: 'строки «Настроек»: лейбл',
  },
  'row-value': {
    size: 14,
    weight: 900,
    lineHeight: '16px',
    colors: ['text-value'],
    example: 'строки «Настроек»: значение',
  },
  'btn-sm': {
    size: 13,
    weight: 800,
    ...assumed,
    colors: ['btn-neutral-fg'],
    example: '«Отменить подписку»',
  },
  note: {
    size: 13,
    weight: 700,
    lineHeight: '17px',
    colors: ['note-fg'],
    example: 'NoteCard',
  },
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
  'filter-chip-label': {
    size: 14,
    weight: 900,
    ...assumed,
    colors: ['accent'],
    example: 'чип «Категории», обычный регистр',
  },
  'filter-sub': {
    size: 13,
    weight: 800,
    lineHeight: '15px',
    colors: ['text-filter-sub'],
    example: '«Показаны все поставщики каталога» (заголовок — title-md)',
  },
  'btn-primary': {
    size: 15,
    weight: 900,
    ...assumed,
    colors: ['white'],
    example: '«Фильтры»',
  },
  'supplier-name': {
    size: 17,
    weight: 900,
    lineHeight: '18px',
    colors: ['text-primary'],
    clamp: { lines: 2 },
    example: 'строка поставщика: имя',
  },
  'supplier-desc': {
    size: 14,
    weight: 500,
    lineHeight: '17px',
    colors: ['text-subtle'],
    clamp: { lines: 2 },
    example: 'строка поставщика: описание',
  },
  'supplier-page-desc': {
    size: 16,
    weight: 500,
    lineHeight: '21px',
    colors: ['text-body'],
    example: 'описание на странице поставщика (имя — title-md)',
  },
  'back-pill': {
    size: 15,
    weight: 900,
    ...assumed,
    colors: ['text-muted-strong'],
    example: '«Назад»',
  },
  /** lh ≈16 по PLAN. */
  'choice-chip': {
    size: 17,
    weight: 900,
    lineHeight: '16px',
    colors: ['choice-chip-fg'],
    clamp: { lines: 2 },
    example: 'чипы категорий',
  },
  'sheet-subtitle': {
    size: 15,
    weight: 800,
    ...assumed,
    colors: ['sheet-subtitle'],
    example: '«Можно выбрать несколько»',
  },
  'radio-label': {
    size: 17,
    weight: 900,
    ...assumed,
    colors: ['text-primary'],
    example: '«Дешевле / Дороже / Новинки»',
  },
  discount: {
    size: 13,
    weight: 900,
    ...assumed,
    colors: ['discount-lime-fg', 'discount-red-fg'],
    example: '«−33%»',
  },
  /** ≈17/800, зачёркивание ≈2px [9318]. */
  'price-old': {
    size: 17,
    weight: 800,
    ...assumed,
    lineThrough: { thickness: 2 },
    colors: ['price-old'],
    example: '«1 500 ₽»',
  },
  'subscribe-title': {
    size: 22,
    weight: 800,
    lineHeight: '23px',
    colors: ['subscribe-title'],
    example: '«Вы находитесь…» [9326]',
  },
  'subscribe-text': {
    size: 16,
    weight: 700,
    lineHeight: '19px',
    colors: ['subscribe-text'],
    example: 'текст SubscribeCard',
  },
  cta: {
    size: 16,
    weight: 800,
    ...assumed,
    colors: ['white'],
    example: '«Оформить подписку»',
  },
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
    colors: ['price-fg'],
    example: 'цена в карусели «Горячих»',
  },
  'state-title': {
    size: 22,
    weight: 800,
    lineHeight: '23px',
    colors: ['text-strong'],
    example: '«Нет активного доступа» [9327]',
  },
  'state-desc': {
    size: 14,
    weight: 700,
    lineHeight: '18px',
    colors: ['text-state-desc'],
    example: 'абзац [9327]',
  },
  plaque: {
    size: 14,
    weight: 700,
    lineHeight: '17px',
    colors: ['text-state-desc'],
    align: 'center',
    example: 'неактивная плашка [9327]',
  },
  'chip-sm': {
    size: 11,
    weight: 800,
    ...assumed,
    colors: ['chip-inactive-fg'],
    example: '«Неактивен»',
  },
} as const satisfies Record<string, TypeStyle>;

/** Все стили одним словарём: ключ — имя стиля из PLAN, в CSS — утилита `type-<ключ>`. */
export const allTypeStyles = { ...typeStyles, ...secondBatchTypeStyles } as const;

export type TypeStyleName = keyof typeof allTypeStyles;

/** line-height ответа FAQ в маркированном списке, ≈ (§12.3). */
export const faqListLineHeight = '19.6px';
