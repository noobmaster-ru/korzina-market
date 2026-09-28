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
    /**
     * Бокс сердца 32,33 в (338; 18): справа 19,67 — кольцо счётчика кончается на 375 (§12.5 «16»
     * — до кольца) [AppHeader].
     */
    favButton: { right: 19.67, top: 18, size: 32.33 },
    search: { top: 65, bottom: 125, width: 358, height: 60 },
    infoCard: {
      top: 148,
      bottom: 351,
      height: 203,
      /** Замер: сверху 16,33 (cap 20,33 ниже верха), по бокам 15,67, снизу 15,33 (PLAN 16) [InfoCard]. */
      padding: { top: 16.33, x: 15.67, bottom: 15.33 },
      /** «ВАЖНО!» 78×23 (PLAN 77×23): 286,33–364,33 × 164,33–187,33 — 16,33 сверху, 15,67 справа. */
      importantPill: { width: 78, height: 23, top: 16.33, right: 15.67 },
    },
    /** Плитка 118,67×142,33 (PLAN ряд 142); ряды 365 / 515,67 [CategoryGrid]. */
    tiles: { top: 365, rowHeight: 142.33, rowGap: 8, columnGap: 7 },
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
    /**
     * Бокс заголовка через 8 от круга 44 (текст с 62; глиф «Б» с 63,33). PLAN «через 10» — до глифа
     * [ScreenHeader A].
     */
    titleGap: 8,
    list: {
      top: 137,
      paddingLeft: 18.7,
      paddingTop: 22.7,
      /** Замер по пяти строкам — ровно 78 (PLAN 78,3) [SubcategoryList]. */
      rowStep: 78,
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
    /**
     * Фото с рамкой: 219,67 на 9300 (80,67–300,33), 219,33 на 9321 — дробная, пропорция
     * 360 : 439 даёт 219,5 при ширине 180 (ProductCard). PLAN «180×219,3». [уточнить] PLAN §12.5.
     */
    photo: { width: 180, height: 219.5 },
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
    /**
     * Замер 9301 (`row`/`col` по рамке): 14–376 × 72,67–604,67. PLAN «73,7–606,3» — верх выше
     * на 1, низ на 1,67. [уточнить] PLAN §12.5.
     */
    gallery: { top: 72.67, bottom: 604.67, width: 362, height: 532 },
    /** Галерея → PriceCard — 10 [9301]. */
    galleryGap: 10,
    /** Карточки под PriceCard через 11,67 [9302] (PLAN «≈11,5»). */
    cardGap: 11.67,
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
    /** Счётчик 25×24 (122,67–147,67 при «0»; ширина — по цифре) [SegmentedTabs, Badge tab]. */
    tabs: {
      top: 76.3,
      bottom: 130.3,
      width: 180,
      height: 54,
      gap: 10,
      counter: { width: 25, height: 24 },
    },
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
    /** ProfileCard 96–190, CurrencyCard 204–297 (PLAN 296 — без нижней рамки), SettingsList 317–463. */
    cards: [
      { top: 96, bottom: 190 },
      { top: 204, bottom: 297 },
      { top: 317, bottom: 463 },
    ],
  },
  /** Шторка контактов [9303], один контакт. */
  contactSheet: {
    top: 444.3,
    handle: { width: 42, height: 5, top: 463, bottom: 468 },
    titleCap: 491.7,
    subtitleCap: 528.7,
    /**
     * Строка 352×72 с рамкой 560–632 (PLAN 631): бокс иконки через 13,17 от внешнего края (PLAN 14 —
     * до глифа), текст с 56,67 от края строки [ContactRow].
     */
    row: { top: 560, bottom: 632, width: 352, height: 72, iconInset: 13.17, textX: 56.67 },
    /** От низа строки (632) до края вьюпорта (PLAN 87,7 — от 631) [SupplierContactsSheet]. */
    bottomGap: 86.67,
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
    /**
     * Колонки 92,5 внутри рамки 1px: центры иконок 56,5 / 148,5 / 241,33 / 333,5 [9295] — у колонок
     * 92,5 это 56,25 / 148,75 / 241,25 / 333,75, у колонок 93 от края бара крайние мимо на 1 px.
     * PLAN «по 93». [уточнить] PLAN §12.5.
     */
    columnWidth: 92.5,
    /** Активный круг по центру колонки. */
    activeCircle: 44,
    /**
     * Бейдж Ø19 со смещением центра (+12,5; −12,5) от центра круга 44 [9294, 9321: 244,33–263,33 ×
     * 643,67–662,67]. PLAN (+12,7; −12,3). [уточнить]
     */
    badge: { size: 19, offsetX: 12.5, offsetY: -12.5 },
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
      /** Иконка 17,33 (≈0,96 от PLAN 18, как всё в «Настройках») [SubscriptionCard InfoRow]. */
      icon: { size: 17.33, x: 35 },
      labelX: 59,
    },
    /** «Отменить подписку» по центру: заливка 111,67–278,33 — 166,67×44 (PLAN 167) [SecondaryButton]. */
    button: { width: 166.67, height: 44, top: 397, bottom: 441 },
    /**
     * Рамка 18–372 (PLAN 18,3–371,7), бокс иконки 19,33 с x 33 (глиф с 35,33; PLAN 34), текст с 62
     * (PLAN 63 — глиф «О») [NoteCard].
     */
    noteCard: {
      left: 18,
      right: 372,
      top: 474,
      bottom: 551,
      gap: 14,
      iconX: 33,
      textX: 62,
    },
  },
  /** Настройки без доступа [9327]: карточка как у 9305. */
  settingsNoAccess: {
    cardHeight: 447,
    /** «Неактивен» 268,67–355 [StatusChip]. */
    chip: { width: 86.33, height: 29 },
    /** Заголовок-состояние в 2 строки — переносится из-за чипа. */
    stateTitleLines: 2,
    dividerY: 190,
    paragraph: { lines: 3, lineHeight: 18 },
    /** Первая строка в 2 строки (h 53), дальше по 51. */
    rows: { first: 53, rest: 51 },
    plaque: { width: 320, height: 58, radius: 15, gapFromLastRow: 39 },
    /** NoteCard 545–622 при карточке до 531 [NoteCard]. */
    noteCardGap: 14,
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
      /**
       * Первая базовая линия ответа на +75 от верха карточки. Низ — 20,1 от последней базовой линии
       * (PLAN «+16» — от низа выносных; подбор по высотам 9306–9313) [Accordion].
       */
      answerFirstBaseline: 75,
      answerBottom: 20.1,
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
      /** Поля 15 вместе с рамкой (PLAN 16): метка с (25; 87,67) [FilterCard]. */
      padding: 15,
      /** «Фильтры» справа, 15 от края; 106,67–154,67 — по центру карточки [PrimaryButton filter]. */
      button: { width: 125, height: 48, right: 15, top: 106.67 },
    },
    list: {
      left: 10,
      right: 380,
      top: 200.7,
      /** Шаг строк 96 (+28 к контенту). */
      rowStep: 96,
      rowExtra: 28,
      /** Фото 68,33 с x 26, рамка 1 px снаружи — габарит 70,33 (PLAN «аватар 68») [SupplierAvatar]. */
      avatar: { size: 68.33, x: 26, outer: 70.33 },
      /** Текст с 107 — глифы с 108,33 (PLAN 108), зазор 11,67 от рамки аватара [SupplierRow]. */
      textX: 107,
      /** Сердце Ø42 в 15 от правого края. */
      heart: { size: 42, right: 15 },
    },
  },
  /** Страница поставщика [9317]: шапки нет. */
  supplier: {
    /** 16–374 × 21,67–239 (PLAN 22–238,7) [SupplierHeaderCard]. */
    card: { left: 16, right: 374, top: 21.67, bottom: 239 },
    /** Рамка 32,67–138 × 38,33–76,33 — 105,33×38 (PLAN 105) [BackPill]. */
    backPill: { width: 105.33, height: 38, x: 32.67, y: 38.33 },
    /** Фото 47,67×68 с (33,67; 95,33), рамка снаружи — 94,33–164,33 (PLAN 47×68 в (34; 95)). */
    avatar: { width: 47.67, height: 68, x: 33.67, y: 95.33 },
    /** Глифы имени с x 97,67 — зазор 14 от рамки аватара (PLAN 97). */
    name: { x: 97.67, lineHeight: 22 },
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
    /**
     * Бейдж скидки: «-33%» 18,33–78,67 × 266,67–291,67 при фото до 300,33 — слева 8,33, снизу
     * 8,67 от внешнего края фото (PLAN ≈60×25, 8 / 7,5); ширина — по тексту [ProductCard].
     */
    discountBadge: { width: 60.33, height: 25, left: 8.33, bottom: 8.67 },
    /** Cap цены на 10 ниже фото, как в списке [9318: 310 при фото до 300,33] (PLAN 11). [уточнить] */
    priceCapBelowPhoto: 10,
    /**
     * Старая цена через 7 на той же базовой линии: глифы цены до 81,00, старой — с 88,67 при
     * боковом отступе глифа ≈0,67 [9318] (PLAN ≈8). [уточнить]
     */
    oldPriceGap: 7,
    nameCapBelowPriceCap: 30,
    name: { lines: 2, lineHeight: 17 },
  },
  /** Поиск на главной [9319]: хедер без изменений (0–138). */
  search: { gridTop: 166, gutter: 12 },
  /** Шторка «Категории» [9315]. */
  categorySheet: {
    top: 201.3,
    /** Ручка на +19,33 от верха шторки (внутри рамки — 18) [BottomSheet]. */
    handleTop: 19.33,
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
      /** Замер 148–374,33 (PLAN до 374) [SubscribeCard]. */
      bottom: 374.33,
      radius: 22,
      /** Паддинги 17,67 / 15,67 / 17,67 (PLAN 18 / 16 / 19) [SubscribeCard]. */
      padding: { top: 17.67, x: 15.67, bottom: 17.67 },
      titleLines: 2,
      textLines: 4,
      /**
       * Кнопка по контенту: рамка 25,67–229 × 309,67–356,67 — 203,33×47, r 17,5 (`rounded-cta`),
       * через 11 после текста (PLAN 203×44, r 16, ≈12) [PrimaryButton cta].
       */
      button: { width: 203.33, height: 47, radius: 17.5, marginTop: 11 },
    },
    hotOffersCard: {
      left: 6,
      right: 384,
      /** Замер 388,33 (PLAN 388,5) [HotOffersCard]. */
      top: 388.33,
      /** Зазор после SubscribeCard. */
      gap: 14,
      radius: 24,
      padding: 15,
      flamePill: { width: 37, height: 30 },
      /** Бокс заголовка через 10 после пилюли (PLAN «через 12» — до глифа 11,33) [HotOffersCard]. */
      titleGap: 10,
      chevron: 24,
      /** Карусель через 12 после заголовка. */
      carouselGap: 12,
      photo: { width: 124, height: 151, radius: 16 },
      /** Фото 41,67–165,67 и 177,33–301,33: шаг 135,67, зазор 11,67 (PLAN 135,7 / 12) [HotCarousel]. */
      step: 135.67,
      itemGap: 11.67,
      /** Cap цены на 8,33 ниже фото (PLAN ≈8,7) [ProductCardCompact]. */
      priceGap: 8.33,
      /** Hot h 21, ширина по тексту (PLAN ≈50×20) [HotBadge sm]; ♡ Ø30. */
      hot: { width: 50, height: 21 },
      fav: { size: 30 },
      /** 7 от внешнего края фото — 6 от внутреннего края рамки [ProductCardCompact]. */
      overlayInset: 7,
    },
  },
  /** Главная без доступа, прокручено [9325]: хедер сворачивается. */
  homeScrolled: {
    /** Синяя полоса закреплена, r низа ≈23 (`rounded-hero-collapsed`). */
    bar: { top: 0, bottom: 83.33, radius: 23 },
    /** Хедер закреплён со сдвигом −51,33: поиск 65 → 13,67 [AppHeader]. */
    search: { width: 358, height: 60, top: 13.67 },
  },
} as const;
