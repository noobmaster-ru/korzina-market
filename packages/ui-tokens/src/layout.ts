// Вертикальный ритм экранов (PLAN §12.5) и методика замеров (§12.0). CSS px от верха webview,
// x — от левого края вьюпорта 390. «cap» — верх прописной буквы (для отступов до cap —
// утилита `trim-cap`). `≈` из PLAN — в комментариях. Номер скриншота — в JSDoc экрана.
//
// Это справочные константы для компонентов, экранов и визуальной сверки; в theme.css они
// не попадают — в разметке те же числа пишутся утилитами (`--spacing: 1px`: `top-65 h-60`).

/** Методика §12.0: как скриншоты @3x переводятся в CSS px. */
export const viewport = {
  width: 390,
  height: 718.67,
  /** Плотность скриншотов: CSS px = px / 3. */
  scale: 3,
  /** Скриншоты 1170×2532; webview начинается с y = 376 px оригинала. */
  screenshot: { width: 1170, height: 2532, webviewTop: 376 },
} as const;

/** Точность замеров §12.0. */
export const measurementPrecision = {
  /** ±1 уровень на канал. */
  colorLevels: 1,
  /** ±0,33 CSS px. */
  size: 0.33,
  /** ≈±0,5 CSS px. */
  radius: 0.5,
} as const;

export const layout = {
  /** Главная [9294]. */
  home: {
    header: { top: 0, bottom: 138 },
    /** Лого ≈97×28 по центру. */
    logo: { width: 97, height: 28, top: 20 },
    favButton: { right: 16 },
    search: { top: 65, bottom: 125, width: 358, height: 60 },
    infoCard: {
      top: 148,
      bottom: 351,
      height: 203,
      padding: 16,
      /** «ВАЖНО!» 77×23 в 16 от угла. */
      importantPill: { width: 77, height: 23, inset: 16 },
    },
    tiles: { top: 365, rowHeight: 142, rowGap: 8, columnGap: 7 },
  },
  /** Каталог [9297]. */
  catalog: {
    search: { top: 16, bottom: 67.3, gutter: 12 },
    tiles: { top: 88.3, gutter: 18, rowHeight: 136, rowGap: 8 },
  },
  /** Категория [9299; 9298 — прокручено на 72,7]. */
  category: {
    search: { top: 10, bottom: 61.3 },
    back: { top: 76.3, bottom: 120.3 },
    /** Заголовок через 10 от кнопки «Назад». */
    titleGap: 10,
    list: {
      top: 137,
      paddingLeft: 18.7,
      paddingTop: 22.7,
      rowStep: 78.3,
      thumb: 64,
      /** Текст через ≈20 от миниатюры. */
      textGap: 20,
    },
    /** Смещение прокрученного состояния 9298. */
    scrolledBy: 72.7,
  },
  /** Список товаров [9300]. */
  productList: {
    /**
     * Круги 44 на 15,3–59,3 — замер 9300, 9301 и 9314 (`measure col 32`: круг с 15,33, линия
     * фаски 57,33–58,33, белая рамка 58,33–59,33), как у шапки поставщиков. В PLAN §12.5
     * «14,3–58,3» [уточнить].
     */
    buttons: { top: 15.3, bottom: 59.3, left: 10, right: 12 },
    gridTop: 80.7,
    photo: { width: 180, height: 219.3 },
    /** Cap цены на 10 ниже фото. */
    priceCapBelowPhoto: 10,
    /** Cap названия на 30 ниже cap цены. */
    nameCapBelowPriceCap: 30,
    rowStep: 306.7,
  },
  /** Товар [9301–9302]. */
  product: {
    /** Замер 9301: 15,3–59,3, как у списка; в PLAN §12.5 «14,3–58,3» [уточнить]. */
    buttons: { top: 15.3, bottom: 59.3 },
    gallery: { top: 73.7, bottom: 606.3, width: 362, height: 532 },
    /** Карточки под галереей через ≈11,5. */
    cardGap: 11.5,
    priceCard: { width: 354, height: 60 },
    description: { width: 358, height: 116, chipHeight: 30 },
    supplier: {
      width: 358,
      height: 182,
      button: { width: 160, height: 67 },
      buttonGap: 8,
      /** Кнопки в 15 от краёв карточки. */
      inset: 15,
    },
  },
  /** Избранное, пустое [9295]. */
  favorites: {
    search: { top: 10, bottom: 61.3, width: 316 },
    /** Кнопка сортировки x 336–380, top 14. */
    sort: { left: 336, right: 380, top: 14 },
    tabs: { top: 76.3, bottom: 130.3, width: 180, height: 54, gap: 10, counter: 24 },
    /** Cap пустого состояния ≈240, по центру. */
    emptyCap: 240,
  },
  /** Избранное заполненное [9321/9322]: на «Поставщиках» поиск во всю ширину. */
  favoritesFilled: {
    suppliersSearch: { left: 10, right: 380, width: 370 },
    suppliersListTop: 144,
  },
  /** Профиль [9296]. */
  profile: {
    overline: { cap: 26, x: 18 },
    displayCap: 49,
    cards: [
      { top: 96, bottom: 190 },
      { top: 204, bottom: 296 },
      { top: 317, bottom: 463 },
    ],
  },
  /** Шторка контактов [9303], один контакт. */
  contactSheet: {
    top: 444.3,
    handle: { width: 42, height: 5, top: 463, bottom: 468 },
    titleCap: 491.7,
    subtitleCap: 528.7,
    /** Строка 352×72: иконка через 14, текст через 56,7. */
    row: { top: 560, bottom: 631, width: 352, height: 72, iconInset: 14, textX: 56.7 },
    /** От низа контента до края вьюпорта. */
    bottomGap: 87.7,
  },
  /**
   * BottomNav: `bottom 16` **без safe-area** — у конкурента индикатор Home лежит поверх бара.
   * С клавиатурой — 16 над ней [9319]. У контента `padding-bottom: 106` (16 + 74 + 16), §5.1.
   */
  bottomNav: {
    width: 372,
    height: 74,
    side: 9,
    bottom: 16,
    columns: 4,
    columnWidth: 93,
    /** Активный круг по центру колонки. */
    activeCircle: 44,
    /** Бейдж Ø19 со смещением (+12,7; −12,3). */
    badge: { size: 19, offsetX: 12.7, offsetY: -12.3 },
    keyboardGap: 16,
    contentPaddingBottom: 106,
  },
  /** Настройки [9305]. */
  settings: {
    /** Круг Ø42 в (16; 20). */
    backButton: { size: 42, x: 16, y: 20 },
    /** Заголовок по центру, cap 31,3–51. */
    titleCap: { top: 31.3, bottom: 51 },
    subscriptionCard: {
      left: 16,
      right: 374,
      top: 84,
      bottom: 460,
      padding: 19,
      /** Cap «Подписка BAZA» +22,7 от верха карточки. */
      captionCap: 22.7,
      /** Чип «Оплачен» справа. */
      chip: { width: 73, height: 29 },
    },
    rows: {
      height: 50,
      divider: 1,
      dividers: [173, 224, 275, 326],
      icon: { size: 18, x: 35 },
      labelX: 59,
    },
    /** «Отменить подписку» по центру. */
    button: { width: 167, height: 44, top: 397, bottom: 441 },
    noteCard: {
      left: 18.3,
      right: 371.7,
      top: 474,
      bottom: 551,
      gap: 14,
      iconX: 34,
      textX: 63,
    },
  },
  /** Настройки без доступа [9327]: карточка как у 9305. */
  settingsNoAccess: {
    cardHeight: 447,
    chip: { width: 86, height: 29 },
    /** Заголовок-состояние в 2 строки — переносится из-за чипа. */
    stateTitleLines: 2,
    dividerY: 190,
    paragraph: { lines: 3, lineHeight: 18 },
    /** Первая строка в 2 строки (h 53), дальше по 51. */
    rows: { first: 53, rest: 51 },
    plaque: { width: 320, height: 58, radius: 15, gapFromLastRow: 39 },
    noteCardGap: 14.3,
  },
  /** FAQ [9306–9313]: шапка как у «Настроек». */
  faq: {
    /** Подзаголовок по центру, базовые линии. */
    subtitleBaselines: [90, 109],
    cards: {
      left: 16,
      right: 374,
      top: 131,
      gap: 10,
      /** Высота закрытой карточки по числу строк вопроса. */
      closedHeight: { 1: 62, 2: 64, 3: 82 },
      questionX: 33,
      chevron: { size: 20, inset: 16 },
      /** Первая базовая линия ответа на +75 от верха карточки, низ +16. */
      answerFirstBaseline: 75,
      answerBottom: 16,
      list: { markerSize: 4, markerX: 57, textX: 73 },
    },
  },
  /** Поставщики [9314/9316]. */
  suppliers: {
    /** Шапка A: кнопка 44 в (10; 15,3). */
    headerButton: { size: 44, x: 10, y: 15.3 },
    filterCard: {
      left: 10,
      right: 380,
      top: 72.7,
      bottom: 188.7,
      padding: 16,
      /** «Фильтры» справа, 15 от края. */
      button: { width: 125, height: 48, right: 15 },
    },
    list: {
      left: 10,
      right: 380,
      top: 200.7,
      /** Шаг строк 96 (+28 к контенту). */
      rowStep: 96,
      rowExtra: 28,
      avatar: { size: 68, x: 26 },
      textX: 108,
      /** Сердце Ø42 в 15 от правого края. */
      heart: { size: 42, right: 15 },
    },
  },
  /** Страница поставщика [9317]: шапки нет. */
  supplier: {
    card: { left: 16, right: 374, top: 22, bottom: 238.7 },
    backPill: { width: 105, height: 38, x: 32.7, y: 38.3 },
    avatar: { width: 47, height: 68, x: 34, y: 95 },
    name: { x: 97, lineHeight: 22 },
    description: { x: 34, lineHeight: 21 },
    actions: {
      left: 16,
      right: 374,
      top: 250.7,
      bottom: 360.7,
      button: { width: 160, height: 67 },
      gap: 8,
      paddingTop: 28,
    },
    gridTop: 380,
  },
  /** Акции [9318]: как список 9300. */
  promo: {
    /** Бейдж скидки ≈60×25 слева 8, снизу 7,5 от фото. */
    discountBadge: { width: 60, height: 25, left: 8, bottom: 7.5 },
    priceCapBelowPhoto: 11,
    /** Старая цена через ≈8 на той же базовой линии. */
    oldPriceGap: 8,
    nameCapBelowPriceCap: 30,
    name: { lines: 2, lineHeight: 17 },
  },
  /** Поиск на главной [9319]: хедер без изменений (0–138). */
  search: { gridTop: 166, gutter: 12 },
  /** Шторка «Категории» [9315]. */
  categorySheet: {
    top: 201.3,
    /** Ручка на +19,3 от верха шторки. */
    handleTop: 19.3,
    /** Cap заголовка на +48 от верха шторки. */
    titleCap: 48,
    grid: { columns: 2, columnWidth: 171.5, gutter: 19, gap: 9, chipHeight: 58, chipHeight2l: 60 },
  },
  /** Шторка сортировки [9320]. */
  sortSheet: {
    top: 373.3,
    handleTop: 19,
    title: { lines: 2, lineHeight: 24 },
    /** Строки 57 + разделитель 1, разделитель и после последней строки. */
    row: { height: 57, divider: 1, dividerAfterLast: true },
    radio: { size: 22, right: 19 },
  },
  /** Главная без доступа [9326]: хедер как 9294, дальше плитки без блокировки [решение 5]. */
  homeNoAccess: {
    subscribeCard: {
      left: 10,
      right: 380,
      top: 148,
      bottom: 374,
      radius: 22,
      /** Паддинги 18 / 16 / 19 (верх / бока / низ). */
      padding: { top: 18, x: 16, bottom: 19 },
      titleLines: 2,
      textLines: 4,
      /** Кнопка по контенту, r 16, отступ сверху ≈12. */
      button: { width: 203, height: 44, radius: 16, marginTop: 12 },
    },
    hotOffersCard: {
      left: 6,
      right: 384,
      top: 388.5,
      /** Зазор после SubscribeCard. */
      gap: 14,
      radius: 24,
      padding: 15,
      flamePill: { width: 37, height: 30 },
      /** Заголовок через 12 после пилюли. */
      titleGap: 12,
      chevron: 24,
      /** Карусель через 12 после заголовка. */
      carouselGap: 12,
      photo: { width: 124, height: 151, radius: 16 },
      step: 135.7,
      itemGap: 12,
      /** Цена ниже фото на 8,7. */
      priceGap: 8.7,
      /** Hot ≈50×20 и ♡ Ø30 с отступом 7. */
      hot: { width: 50, height: 20 },
      fav: { size: 30 },
      overlayInset: 7,
    },
  },
  /** Главная без доступа, прокручено [9325]: хедер сворачивается. */
  homeScrolled: {
    /** Синяя полоса закреплена, r низа ≈23 (`rounded-hero-collapsed`). */
    bar: { top: 0, bottom: 83, radius: 23 },
    search: { width: 358, height: 60, top: 13.7 },
  },
} as const;
