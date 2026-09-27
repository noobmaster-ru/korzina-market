// Градиенты и составные рецепты PLAN §12.1: фон со всеми слоями (блики), ободки, кольца,
// свечения. В CSS градиент — `--gradient-<имя>` и утилита `bg-<имя>` (только фон, все слои),
// рецепт — утилита `recipe-<имя>` (фон + рамка + inset-ободки + кольцо + тень + цвет текста).
//
// Имя = токен PLAN без префикса `gradient-` и суффикса `-bg`: `gradient-primary` → `primary`,
// `nav-bg` → `nav`, `note-bg` → `note`. Точное имя в PLAN — поле `plan`.
//
// Где замер разошёлся с PLAN, значение — по замеру (sRGB-эталоны, подбор угла и стопов
// наименьшими квадратами по точкам вне текста и ободков), в JSDoc — скрины, rmse и значение
// PLAN, пометка [уточнить]: PLAN §12.1 требует правки. Стопы подобраны на углах бокса, поэтому
// у круглых и пилюльных элементов они чуть выходят за видимые цвета. Стеклянные элементы
// конкурента (таб, круг нав-бара, бейдж, кнопки, InfoCard) идут под ≈145deg, а не 90/180deg.

import type { Color, ColorToken } from './colors.ts';
import type { ShadowToken } from './shadows.ts';

export interface GradientToken {
  /** Имя токена в PLAN §12.1. */
  readonly plan: string;
  /** Основной градиент — нижний слой. */
  readonly base: string;
  /** Блик — слой (или слои через запятую) поверх основного градиента. */
  readonly highlight?: string;
  readonly where: string;
}

// Строки записаны целиком, без вызовов на верхнем уровне модуля: так бандлер выбрасывает
// неиспользуемые токены (`sideEffects` пакета — только *.css).

export const gradients = {
  primary: {
    plan: 'gradient-primary',
    base: 'linear-gradient(90deg, #3AA2FD, #2A8FF9 50%, #157DF8)',
    /**
     * Блик — пятно сверху и под ним вертикальная полоса, чуть смещённая вправо (на эталоне —
     * косая «стеклянная» полоса: пик белого α≈0,59 у x≈54 вверху и α≈0,29 у x≈64 внизу).
     * Замер 9295 (на 9321 таб тот же), точки вне текста и свечения счётчика: rmse 3,4, max 13;
     * блик PLAN `radial-gradient(40% 80% at 22% 15%, rgba(255,255,255,.55), transparent 70%)`
     * давал rmse 15,2, max 75. [уточнить] PLAN §12.1.
     */
    highlight:
      'radial-gradient(32% 75% at 26.5% 11%, rgba(255, 255, 255, 0.52), transparent), radial-gradient(19% 172% at 30% 46%, rgba(255, 255, 255, 0.29), transparent)',
    where: 'активный таб (ободки — recipe-primary)',
  },
  'nav-active': {
    plan: 'gradient-nav-active',
    /**
     * Замер 9294 и 9296 (круг «Каталог» и «Профиль»): rmse 0,5, max 2. PLAN
     * `linear-gradient(180deg, #3795FD, #1D7FF6)` — rmse 3,5, max 9: слева и справа на одной
     * высоте цвет разный. [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(145deg, #3E9CFE, #1476F3)',
    where: 'активный круг нав-бара (ободки — recipe-nav-active)',
  },
  badge: {
    plan: 'gradient-badge',
    /**
     * Замер 9294 и 9305 (бейдж пиксель в пиксель одинаковый): rmse 0,75, max 3. PLAN
     * `linear-gradient(180deg, #2C90FD, #197BF6)` — rmse 3,9, max 9. [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(145deg, #389EFF, #0E6EF3)',
    where: 'бейдж-счётчик (кольцо — recipe-badge), цифра белая',
  },
  hot: {
    plan: 'gradient-hot',
    /**
     * Замер 9300 и 9318: rmse 1,0 и 1,4; тот же токен на малом бейдже карусели 9326 — 3,5.
     * PLAN `linear-gradient(135deg, #FDB041, #FC7D38 50%, #F35B47)` + пятно `#FDE198` —
     * rmse 7,3, max 36; вариант PLAN для карусели `linear-gradient(90deg, #F9B242, #F25E3F)`
     * на 9326 — 11,0: один токен на оба размера. `#FDE198` из PLAN — это ободок (recipe-hot).
     * [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(135deg, #FDD649, #FD7636 50%, #ED4A51)',
    /** Пятно слева сверху — та же геометрия, что у бейджей скидки (замер 9300, 9318). */
    highlight: 'radial-gradient(22% 50% at 28% 17%, rgba(255, 255, 255, 0.62), transparent)',
    where: 'бейдж Hot ≈61×25 и малый ≈50×20 в карусели [9326]',
  },
  notice: {
    plan: 'gradient-notice',
    /**
     * Замер 9294 (InfoCard) и 9326 (SubscribeCard), точки вне текста и кнопки: rmse 0,7 и 0,8,
     * max 2. PLAN `linear-gradient(135deg, #FEF9CF, #FEF5BB 35%, #FEEB87)` — 2,5 и 2,0, max 11.
     * [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(145deg, #FFFAD2, #FEF4B6 35%, #FFEA84)',
    where: 'InfoCard «ВАЖНО!», SubscribeCard [9326]',
  },
  page: {
    plan: 'gradient-page',
    base: 'linear-gradient(180deg, #F8FAFE, #F3F6FB 30%, #F1F4FA 45%, #EEF2F8 70%, #EDF1F7)',
    where: 'фон экрана, прокручивается вместе с контентом',
  },
  'surface-tint': {
    plan: 'gradient-surface-tint',
    base: 'linear-gradient(135deg, #FEFFFF, #F0F8FE)',
    where: 'профиль, валюта',
  },
  'surface-button': {
    plan: 'gradient-surface-button',
    base: 'linear-gradient(135deg, #F9FBFD, #EDF2F9)',
    where: 'кнопки поставщика',
  },
  'contact-row': {
    plan: 'gradient-contact-row',
    base: 'linear-gradient(135deg, #F6F8FD, #EDF2F9)',
    where: 'строка контакта в шторке',
  },
  'tab-inactive': {
    plan: 'gradient-tab-inactive',
    /**
     * Замер 9295 и 9321 (таб «Поставщики»), точки вне текста и свечения счётчика: rmse 1,2,
     * max 4. PLAN `linear-gradient(180deg, #FFFFFF, #F3F8FE)` — 4,4, max 17: от белого слева
     * сверху к голубому справа снизу. Голубое свечение вокруг счётчика — отдельный слой
     * компонента. [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(145deg, #FFFFFE, #E2F0FD)',
    where: 'неактивный таб',
  },
  'label-chip': {
    plan: 'gradient-label-chip',
    base: 'linear-gradient(90deg, #FDFEFD, #F1F4FA)',
    where: 'LabelChip («ОПИСАНИЕ»)',
  },
  sheet: {
    plan: 'gradient-sheet',
    base: 'linear-gradient(180deg, #F5F5F6, #ECEEEF 45%, #E5E8EC)',
    where: 'шторка',
  },
  nav: {
    plan: 'nav-bg',
    base: 'linear-gradient(180deg, rgba(253, 253, 254, 0.95), rgba(246, 248, 253, 0.95))',
    where: 'BottomNav, без blur: текст под баром резкий, пропускает ≈5%',
  },
  'favorite-btn-active': {
    plan: 'favorite-btn-active',
    base: 'linear-gradient(180deg, #FEFCFC, #FED6DF)',
    where:
      'активная кнопка-сердце в списке поставщиков [9322] (кайма, кольцо, свечение — recipe-favorite-btn-active)',
  },
  note: {
    plan: 'note-bg',
    base: 'linear-gradient(180deg, #F2F4F7, #F7F9FB)',
    where: 'NoteCard (рамка — note-border)',
  },
  'subscription-card': {
    plan: 'gradient-subscription-card',
    /** ≈ по PLAN. */
    base: 'linear-gradient(160deg, #FEFEFE, #ECF5FE)',
    where: 'SubscriptionCard [9305]',
  },
  'filter-card': {
    plan: 'gradient-filter-card',
    /**
     * Замер 9314, точки вне текста, чипа и свечения кнопки (то есть поля карточки): rmse 1,4,
     * max 7; PLAN `linear-gradient(180deg, #FAFBFE, #F1F5FA)` — 2,8, max 9: левый край светлее.
     * Карточка одна, правая половина под свечением «Фильтров», угол 150–170deg определён
     * слабо. [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(165deg, #FDFEFF, #F0F4F9)',
    where: 'FilterCard [9314]',
  },
  'button-primary': {
    plan: 'gradient-button-primary',
    /**
     * Замер 9314, точки вне текста и иконки: rmse 0,8, max 3. PLAN `linear-gradient(90deg,
     * #2391FE, #127CF9)` + «блик сверху до #3A99FC» (слой на всю высоту) — rmse 11,7, max 31:
     * блик — одна строка 1px под рамкой (inset в recipe-button-primary), заливка почти ровная.
     * Тот же градиент у cta. [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(145deg, #2593FE, #1179F8)',
    where: '«Фильтры» [9314] (ободок, блик и свечение — recipe-button-primary)',
  },
  'choice-chip': {
    plan: 'gradient-choice-chip',
    base: 'linear-gradient(90deg, #FAFCFE, #EFF4FB)',
    where: 'чипы шторки категорий [9315] (кайма — recipe-choice-chip)',
  },
  'avatar-placeholder': {
    plan: 'avatar-placeholder',
    base: 'linear-gradient(180deg, #F1F1F4, #EDEEF1)',
    where: 'поставщик без аватара (иконка store — text-primary)',
  },
  'discount-lime': {
    plan: 'gradient-discount-lime',
    /**
     * Замер 9318 (−33%): rmse 1,0, max 8. PLAN `linear-gradient(90deg, #F0F57D, #D0F471 50%,
     * #B2F36D)` + пятно `#FBFDEA` — 6,4, max 41. `#FBFDEA` — пик пятна; строки 1px под
     * ободком — inset в recipe-discount-lime. [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(135deg, #FCF57A, #CFF471 50%, #A1F369)',
    highlight: 'radial-gradient(22% 50% at 28% 17%, rgba(255, 255, 255, 0.85), transparent)',
    where: 'бейдж −33% [9318]',
  },
  'discount-red': {
    plan: 'gradient-discount-red',
    /**
     * Замер 9318 (−60%, −87%, −80%): rmse 1,2–1,6. PLAN `linear-gradient(90deg, #FA6A55,
     * #F2544D 50%, #EA3B45)` + пятно `#FDDEDA` — 12,3, max 59. `#FDDEDA` — верхняя строка
     * 1px под ободком (inset в recipe-discount-red). [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(135deg, #FE7558, #F2524C 50%, #E63041)',
    highlight: 'radial-gradient(22% 50% at 28% 17%, rgba(255, 255, 255, 0.62), transparent)',
    where:
      'бейдж −60…−87% [9318]; порог цвета [уточнить], по умолчанию 50% (`discountRedThreshold`)',
  },
  cta: {
    plan: 'gradient-cta',
    /**
     * Замер 9326, точки вне текста: rmse 0,7, max 3 — тот же градиент, что у «Фильтров».
     * PLAN `linear-gradient(90deg, #2492FE, #137CF9)` — 1,7, max 6. [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(145deg, #2693FE, #1179F8)',
    where: 'кнопка «Оформить подписку» [9326]; ≈ gradient-button-primary',
  },
  'hot-card': {
    plan: 'hot-card-bg',
    /**
     * PLAN: «`#FDFDFE`, сверху лёгкое затемнение `#F7F6F3`». Длина затемнения — замер 9326
     * (столбец x = 330): к `#FDFDFE` выходит через ≈27px от верха карточки.
     */
    base: 'linear-gradient(180deg, #F7F6F3, #FDFDFE 27px)',
    where: 'карточка «Горячие предложения» [9326]',
  },
  'hot-badge-lg': {
    plan: 'gradient-hot-badge-lg',
    /**
     * Замер 9326 (пилюля 21–58 × 403,33–433,33): rmse 0,5, max 2; PLAN `linear-gradient(90deg,
     * #FECD3A, #FE4321)` — 1,5, max 5. [уточнить] PLAN §12.1.
     */
    base: 'linear-gradient(90deg, #FED13B, #FE3F21)',
    where: 'пилюля с пламенем в заголовке «Горячих» [9326], иконка flame белая',
  },
  'info-plaque': {
    plan: 'gradient-info-plaque',
    base: 'linear-gradient(90deg, #E8EEF6, #E3EBF5)',
    where: 'неактивная плашка «Автопродление выключено…» [9327]',
  },
  shimmer: {
    plan: 'skeleton',
    base: 'linear-gradient(90deg, #DCE1E8, #E6EAF0 50%, #DCE1E8)',
    where: 'шиммер скелетона `#DCE1E8→#E6EAF0` (утилита skeleton)',
  },
} as const satisfies Record<string, GradientToken>;

export type GradientName = keyof typeof gradients;

/** Слои `background-image` градиента: блик сверху, основной градиент снизу. */
export function gradientLayers(token: GradientToken): string[] {
  return token.highlight ? [token.highlight, token.base] : [token.base];
}

/** Порог скидки, с которого бейдж красный (`discount-red`), %; ниже — лаймовый [уточнить]. */
export const discountRedThreshold = 50;

export interface Recipe {
  /** Строка PLAN §12.1, из которой собран рецепт. */
  readonly plan: string;
  readonly gradient: GradientName;
  /**
   * Рамка 1px по периметру («ободок», «кайма», «рамка»). Фон заходит под неё
   * (`background-origin: border-box`), поэтому габарит элемента равен замеру.
   */
  readonly border?: Color;
  /** Внутренние ободки и кольца — `box-shadow: inset …` (слот `inset-shadow-*` Tailwind). */
  readonly inset?: readonly string[];
  /** Кольцо снаружи элемента (слот `ring-*` Tailwind). */
  readonly ring?: { readonly width: number; readonly color: Color };
  /** Свечение (слот `shadow-*` Tailwind): имя из shadows.ts. */
  readonly shadow?: ShadowToken;
  /** Цвет текста и иконки (`currentColor`). */
  readonly color?: ColorToken;
  /** Тень текста (`text-shadow`): у белого текста бейджей — тёмная строка 1px под глифом. */
  readonly textShadow?: string;
  readonly where: string;
}

/**
 * Строки 1px под ободком бейджей Hot и скидки — одинаковые у всех трёх (замер 9300, 9318):
 * сверху белый α 0,62 (над #FD8D3B → #FDD4B5, над #C8F470 → #EBFAC9, над #F4564E → #F9BEBB),
 * снизу тёмный α 0,1 (над #FA6B3C → #E4653E, над #CDF371 → #BBE06E, над #F1544D → #DD524D).
 * В PLAN их нет [уточнить].
 */
const BADGE_INSET = ['0 1px 0 rgba(255, 255, 255, 0.62)', '0 -1px 0 rgba(40, 50, 70, 0.1)'];

/**
 * Тень белого текста Hot и красного бейджа: строка 1px сразу под глифом, без размытия
 * (замер 9300: под «H» #E4662D над #FC7136; 9318: под «−» #DF5D53 над #F66A5E). [уточнить]
 */
const BADGE_TEXT_SHADOW = '0 1px 0 rgba(120, 45, 25, 0.2)';

/**
 * Рецепты — всё, что строка PLAN §12.1 говорит об элементе, кроме формы и размеров.
 * Тени идут через слоты Tailwind, поэтому `shadow-none` или `ring-0` снимают свою часть,
 * а `bevel` / `inset-shadow-*` рядом с рецептом перетирают его inset-ободки.
 */
export const recipes = {
  primary: {
    plan: 'gradient-primary + glow-tab',
    gradient: 'primary',
    /**
     * Верхний ободок — белый α 0,5, а не сплошной `#BDE0FE` из PLAN: на 9295 под ним то фон
     * блика, то база (x 30 → #B9DEFF, x 100 → #A8D3FE, x 150 → #95C8FD). [уточнить] PLAN §12.1.
     */
    inset: ['0 1px 0 rgba(255, 255, 255, 0.5)', '0 -1px 0 #3C93EC'],
    shadow: 'glow-tab',
    color: 'on-accent',
    where: 'активный таб',
  },
  'nav-active': {
    plan: 'gradient-nav-active + glow-nav',
    gradient: 'nav-active',
    /**
     * Сверху — светлый ободок 1px, белый α 0,42 (9294, 9296: #89C1FD над #3493FC); в PLAN
     * только нижний `#166FE4`. [уточнить] PLAN §12.1.
     */
    inset: ['0 1px 0 rgba(255, 255, 255, 0.42)', '0 -1px 0 #166FE4'],
    shadow: 'glow-nav',
    where: 'активный круг нав-бара Ø44; «подъём» даёт только свечение, круг центрирован',
  },
  badge: {
    plan: 'gradient-badge + glow-badge',
    gradient: 'badge',
    /**
     * Кольцо светлее `#B6D6FD` из PLAN: верх #BFDAFD, низ #C4E1FE, лево #C0DBFC, право
     * #C4E0FD (9294, 9305). Под кольцом сверху — строка 1px белого α 0,43 (#85C0FD над
     * #2C90FC): полоса 2px, первая строка которой под кольцом. [уточнить] PLAN §12.1.
     */
    inset: ['0 0 0 1px #C2DDFD', '0 2px 0 rgba(255, 255, 255, 0.43)'],
    shadow: 'glow-badge',
    color: 'white',
    where: 'бейдж-счётчик нав-бара Ø19',
  },
  hot: {
    plan: 'gradient-hot',
    gradient: 'hot',
    /**
     * Ободок 1px — «#FDE198» из PLAN: по замеру 9300 он неровный (сверху #FDCA94…#FED294,
     * слева #FBC598, справа #FEDC95, снизу #FED495…#FEE4A5), здесь — среднее. [уточнить]
     */
    border: '#FDD096',
    inset: BADGE_INSET,
    color: 'white',
    textShadow: BADGE_TEXT_SHADOW,
    where: 'бейдж Hot ≈61×25 (в карусели ≈50×20)',
  },
  'button-primary': {
    plan: 'gradient-button-primary',
    gradient: 'button-primary',
    border: '#BBDAFE',
    /**
     * «Блик сверху» PLAN — одна строка 1px под рамкой: белый α 0,38 (9314: #74B7FD над
     * #1E8AFC). [уточнить] PLAN §12.1.
     */
    inset: ['0 1px 0 rgba(255, 255, 255, 0.38)'],
    /** PLAN: «свечение ≈ glow-tab». */
    shadow: 'glow-tab',
    color: 'white',
    where: '«Фильтры» 125×48 [9314]',
  },
  cta: {
    plan: 'gradient-cta',
    gradient: 'cta',
    border: 'rgba(255, 255, 255, 0.7)',
    inset: ['0 1px 0 rgba(255, 255, 255, 0.35)'],
    shadow: 'glow-cta',
    color: 'white',
    where: '«Оформить подписку» 203×44 [9326]',
  },
  'discount-lime': {
    plan: 'gradient-discount-lime',
    gradient: 'discount-lime',
    border: '#DFFC92',
    inset: BADGE_INSET,
    color: 'discount-lime-fg',
    where: 'бейдж −33% [9318]',
  },
  'discount-red': {
    plan: 'gradient-discount-red',
    gradient: 'discount-red',
    /**
     * Ободок темнее `#FDBFBA` из PLAN: 9318 сверху #FAB3B3…#FBB6B4, слева #F9AFB1, справа
     * #FDBCB6, снизу #FBB6B4…#FDCFCC — здесь среднее. [уточнить] PLAN §12.1.
     */
    border: '#FAB5B4',
    inset: BADGE_INSET,
    color: 'discount-red-fg',
    textShadow: BADGE_TEXT_SHADOW,
    where: 'бейдж −60…−87% [9318]',
  },
  'favorite-btn-active': {
    plan: 'favorite-btn-active',
    gradient: 'favorite-btn-active',
    border: '#FFFFFF',
    ring: { width: 4, color: 'rgba(254, 79, 120, 0.14)' },
    shadow: 'glow-favorite',
    color: 'favorite',
    where: 'FavoriteButton Ø42 в списке поставщиков [9322]',
  },
  'choice-chip': {
    plan: 'gradient-choice-chip',
    gradient: 'choice-chip',
    /** ≈ по PLAN. */
    border: '#FDFEFE',
    color: 'choice-chip-fg',
    where: 'ChipButton шторки категорий [9315]',
  },
  'hot-badge-lg': {
    plan: 'gradient-hot-badge-lg',
    gradient: 'hot-badge-lg',
    color: 'white',
    where: 'пилюля-пламя 37×30 [9326]',
  },
} as const satisfies Record<string, Recipe>;

export type RecipeName = keyof typeof recipes;
