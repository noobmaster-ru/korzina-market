// Истории ProductCard: каждая карточка, видимая на эталонах, — история со сверкой. Фото — вырезки
// из эталонов (visual/fixtures.manifest.ts, visual/fixtures-manifest/product.ts), из которых
// загрузчик стирает оверлеи эталона: обод сердца, пилюлю точек, Hot, скидку и углы за скруглением
// рамки (`erasedFixtureUrls`). Внутренняя область фото закрыта масками (`photoMasks`): фикстура из
// того же эталона совпадает сама с собой и растворяет оверлеи. Открыты рамка фото с углами,
// оверлеи ± 6 и всё под фото — цена, старая цена, название.
//
// В карточке целиком оверлей всё равно тонет среди границ текста: сдвиг одного сердца на 4 px там
// проходит. Поэтому у каждой карточки есть ещё полосы фото — «верх» (углы, рамка, сердце, Hot) и
// «низ» (углы, рамка, скидка, точки), см. ниже. Контроль полос (кадр с внедрённым CSS): сердце со
// сдвигом на 3–4 px (9300, 9317, 9319), Hot со сдвигом на 4 px (9300, 9321), без Hot, без точек sm,
// точки ниже на 3 px, без скидки или со сдвигом скидки на 4 px, скругление фото 8 вместо 16 —
// FAIL; без сердца — FAIL на 9300 и 9319. Впритык проходят (95,1–95,7 %) полосы с пёстрым фото
// у края: без сердца на 9317 и 9318, без точек xs на 9318 — там обод и пилюля — малая доля границ
// рядом с фактурой; место пилюли xs сверяют истории PhotoDots (без неё — FAIL).
// Тексты — со скриншотов (TEXTS.md: цены и названия — контент каталога).
//
// Остаточные расхождения (review.png и границы просмотрены):
// - текст эталона шире нашего на 2–3 % при той же высоте глифов — компенсирован трекингом
//   (ProductCard.tsx, [уточнить]); штрихи у эталона на 0,33–0,67 толще (сглаживание iOS);
// - «только эталон» у сердца — фактура фото сквозь кольцо «в избранном» (в стёртой фикстуре там
//   гладкая заливка); у 9321 кольцо и свечение FavoriteButton чуть расходятся по дуге (см.
//   FavoriteButton.stories) — в полосах 9321 сердце «в избранном» под маской;
// - «Акции» [9318]: старая цена начинается там же (±0,33), а кончается на 1–1,33 правее — текст
//   OldPrice шире на ≈2 % (компонент другой группы).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Heart, MessageCircle } from 'lucide-react';
import {
  erasedFixtureUrls,
  PHOTO_OVERLAYS,
  type PhotoOverlays,
  photoMasks,
} from '../../visual/fixtures-manifest/product.ts';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { SegmentedTabs } from '../controls/SegmentedTabs.tsx';
import type { CarouselPhoto } from '../lib/photo.tsx';
import { ProductCard, ProductCardSkeleton } from './ProductCard.tsx';
import { SupplierAction, SupplierActionsCard } from './SupplierBlock.tsx';

const meta = {
  title: 'Cards/ProductCard',
  component: ProductCard,
  args: {
    photos: ['/fixtures/product-grid-1.webp'],
    name: 'Рубашка',
    price: '1 700 ₽',
    favorite: false,
    favoriteLabel: 'В избранное',
    href: '#',
  },
  argTypes: {
    dots: { control: 'inline-radio', options: ['sm', 'xs'] },
  },
  // Фикстуры без оверлеев эталона — до рендера: декоратор кадра ждёт уже готовые картинки.
  loaders: [
    async ({ args }) => ({ erased: await erasedFixtureUrls(photoUrls(args.photos ?? [])) }),
  ],
  render: (args, { loaded }) => (
    <ProductCard {...args} photos={erasedPhotos(args.photos, loaded)} />
  ),
} satisfies Meta<typeof ProductCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Фото карусели: фикстура первым слайдом, остальные слайды не видны — та же картинка. */
const photos = (fixture: string, count: number) =>
  Array.from({ length: count }, () => `/fixtures/${fixture}.webp`);

/** Адреса фикстур → стёртые загрузчиком (blob:). */
/** Адреса фото истории: фикстуры — строки (источников `<picture>` у историй нет). */
function photoUrls(list: readonly CarouselPhoto[]): string[] {
  return list.filter((photo): photo is string => typeof photo === 'string');
}

function erasedPhotos(
  list: readonly CarouselPhoto[],
  loaded: Record<string, unknown>,
): CarouselPhoto[] {
  const map = (loaded.erased ?? {}) as Record<string, string>;
  return list.map((photo) => (typeof photo === 'string' ? (map[photo] ?? photo) : photo));
}

/** Геометрия фото фикстуры на эталоне. */
function overlaysOf(fixture: string): PhotoOverlays {
  const overlays = PHOTO_OVERLAYS[fixture];
  if (!overlays)
    throw new Error(`Нет оверлеев фикстуры ${fixture} (visual/fixtures-manifest/product.ts)`);
  return overlays;
}

/** Верх нав-бара на эталонах 9300/9317/9318/9321 (§12.5 BottomNav: 372×74, bottom 16). */
const NAV_TOP = 628.67;

/**
 * Карточка на месте фото фикстуры на эталоне. Область — карточка ± 4 по x, сверху от фото − 4,
 * снизу — 300 от верха фото (под названием) или верх нав-бара: ниже него карточка под баром.
 * Маски — внутренняя область фото без рамки, углов и оверлеев (`photoMasks`).
 */
function cardVisual(fixture: string): VisualParams {
  const overlays = overlaysOf(fixture);
  const { x, y, width } = overlays.photo;
  const bottom = Math.min(y + 300, NAV_TOP);
  return {
    ref: overlays.ref,
    place: { x, y, width },
    region: { x: x - 4, y: y - 4, width: width + 8, height: bottom - (y - 4) },
    masks: photoMasks(overlays),
  };
}

// ── «Блузки и рубашки» [9300]: колонки 10 / 200, ряды 80,67 / 387,33 ──────────────────────────

/** 1-я карточка: 5 фото, «1 700 ₽», «Рубашка». */
export const Grid9300Card1: Story = {
  name: 'Сетка 1 (9300)',
  tags: ['visual'],
  args: { photos: photos('product-grid-1', 5) },
  parameters: { visual: cardVisual('product-grid-1') },
};

/** 2-я карточка: «500 ₽», «Блузка». */
export const Grid9300Card2: Story = {
  name: 'Сетка 2 (9300)',
  tags: ['visual'],
  args: { photos: photos('product-grid-2', 5), price: '500 ₽', name: 'Блузка' },
  parameters: { visual: cardVisual('product-grid-2') },
};

/**
 * 3-я карточка с Hot: 4 фото, «250 ₽». Ниже 628,67 — нав-бар: строка цены видна наполовину,
 * название — под баром (текст названия не сверяется).
 */
export const Grid9300Card3: Story = {
  name: 'Сетка 3, Hot (9300)',
  tags: ['visual'],
  args: { photos: photos('product-grid-3', 4), price: '250 ₽', name: 'Блузка', hot: 'Hot' },
  parameters: { visual: cardVisual('product-grid-3') },
};

/** 4-я карточка: «1 700 ₽»; название под нав-баром. */
export const Grid9300Card4: Story = {
  name: 'Сетка 4 (9300)',
  tags: ['visual'],
  args: { photos: photos('product-grid-4', 5), name: 'Рубашка с акцентом' },
  parameters: { visual: cardVisual('product-grid-4') },
};

// ── «Акции» [9318]: точки xs, второй ряд — 388,33 (на 1 ниже, чем у 9300) ─────────────────────

/** 1-я: Hot, «-33%», «999 ₽» и «1 500 ₽», название в 2 строки. */
export const Promo9318Card1: Story = {
  name: '«Акции» 1 (9318)',
  tags: ['visual'],
  args: {
    photos: photos('product-promo-1', 4),
    dots: 'xs',
    hot: 'Hot',
    discount: 33,
    price: '999 ₽',
    oldPrice: '1 500 ₽',
    name: 'Мужской костюм двойка',
  },
  parameters: { visual: cardVisual('product-promo-1') },
};

/** 2-я: Hot, «-60%», «799 ₽» и «2 000 ₽», «Костюм 3в-1». */
export const Promo9318Card2: Story = {
  name: '«Акции» 2 (9318)',
  tags: ['visual'],
  args: {
    photos: photos('product-promo-2', 4),
    dots: 'xs',
    hot: 'Hot',
    discount: 60,
    price: '799 ₽',
    oldPrice: '2 000 ₽',
    name: 'Костюм 3в-1',
  },
  parameters: { visual: cardVisual('product-promo-2') },
};

/** 3-я: Hot, «-87%», «200 ₽» и «1 500 ₽»; название под нав-баром. */
export const Promo9318Card3: Story = {
  name: '«Акции» 3 (9318)',
  tags: ['visual'],
  args: {
    photos: photos('product-promo-3', 5),
    dots: 'xs',
    hot: 'Hot',
    discount: 87,
    price: '200 ₽',
    oldPrice: '1 500 ₽',
    name: 'Кофта',
  },
  parameters: { visual: cardVisual('product-promo-3') },
};

/** 4-я: Hot, «-80%», «300 ₽» и «1 500 ₽»; название под нав-баром. */
export const Promo9318Card4: Story = {
  name: '«Акции» 4 (9318)',
  tags: ['visual'],
  args: {
    photos: photos('product-promo-4', 5),
    dots: 'xs',
    hot: 'Hot',
    discount: 80,
    price: '300 ₽',
    oldPrice: '1 500 ₽',
    name: 'Костюм двойка',
  },
  parameters: { visual: cardVisual('product-promo-4') },
};

// ── Избранное [9321]: сердца залиты, ряд с 152,33 ────────────────────────────────────────────

/**
 * Над сеткой 9321 — табы «Товары 2 / Поставщики 2» (SegmentedTabs, 10–380 × 76,33–130,33, вне
 * области): голубое свечение активного таба доходит до верха фото 1-й карточки (100; 150 —
 * #D5E7FC, у истории SegmentedTabs — #D6E8FB), и на нём видна белая рамка фото.
 */
function withFavoritesTabs(x: number, y: number): Story['render'] {
  return (args, { loaded }) => (
    <>
      <SegmentedTabs
        aria-label="Избранное"
        tabs={[
          { value: 'products', label: 'Товары', count: 2 },
          { value: 'suppliers', label: 'Поставщики', count: 2 },
        ]}
        value="products"
        className="absolute"
        style={{ left: 10 - x, top: 76.33 - y, width: 370 }}
      />
      <ProductCard {...args} photos={erasedPhotos(args.photos, loaded)} />
    </>
  );
}

export const Fav9321Card1: Story = {
  name: 'Избранное 1 (9321)',
  tags: ['visual'],
  args: {
    photos: photos('product-fav-1', 3),
    favorite: true,
    favoriteLabel: 'В избранное',
    price: '4 500 ₽',
    name: 'Мужской спортивный костюм',
  },
  render: withFavoritesTabs(10, 152.33),
  parameters: { visual: cardVisual('product-fav-1') },
};

export const Fav9321Card2: Story = {
  name: 'Избранное 2, Hot (9321)',
  tags: ['visual'],
  args: {
    photos: photos('product-fav-2', 4),
    favorite: true,
    favoriteLabel: 'В избранное',
    hot: 'Hot',
    price: '499 ₽',
    name: 'Мужской спортивный костюм',
  },
  render: withFavoritesTabs(200, 152.33),
  parameters: { visual: cardVisual('product-fav-2') },
};

// ── Страница поставщика [9317]: сетка с 380,33; строка цены видна, название — под нав-баром ──

/**
 * Над сеткой 9317 — карточка действий (16–374 × 250,67–360,67): её тень ложится на верх фото, и на
 * потемневшем фоне видна белая рамка фото (без карточки рамка на светлом фоне пропадает). Карточка
 * — вне области сверки, рисуется в координатах кадра от места фото (x; y).
 */
function withActionsCard(x: number, y: number): Story['render'] {
  return (args, { loaded }) => (
    <>
      <SupplierActionsCard
        className="absolute"
        style={{ left: 16 - x, top: 250.67 - y, width: 358 }}
      >
        <SupplierAction icon={MessageCircle}>Контакты поставщика</SupplierAction>
        <SupplierAction icon={Heart}>Избранное</SupplierAction>
      </SupplierActionsCard>
      <ProductCard {...args} photos={erasedPhotos(args.photos, loaded)} />
    </>
  );
}

export const Supplier9317Card1: Story = {
  name: 'Поставщик 1 (9317)',
  tags: ['visual'],
  args: { photos: photos('product-supplier-1', 5), price: '1 100 ₽', name: 'Детский костюм' },
  render: withActionsCard(10, 380.33),
  parameters: { visual: cardVisual('product-supplier-1') },
};

export const Supplier9317Card2: Story = {
  name: 'Поставщик 2 (9317)',
  tags: ['visual'],
  args: { photos: photos('product-supplier-2', 4), price: '2 300 ₽', name: 'Костюм тройка' },
  render: withActionsCard(200, 380.33),
  parameters: { visual: cardVisual('product-supplier-2') },
};

// ── Поиск «Штаны» [9319]: поля 12, карточки 178, верх 166 ─────────────────────────────────────

/**
 * Нав-бар 9319 стоит над клавиатурой (§12.5: «16 над ней») и закрывает середину фото: бар
 * 292,67–366,67 вместе с тенью и свечением активного круга. Ниже 382,33 — клавиатура
 * (compareOnly манифеста). Сверяются верх фото с сердцем и углами и полоса 366,67–382,33 с низом
 * пилюли и нижними углами.
 */
function searchVisual(fixture: string): VisualParams {
  const overlays = overlaysOf(fixture);
  const { x, y, width } = overlays.photo;
  return {
    ref: '9319',
    place: { x, y, width },
    region: { x: x - 4, y: y - 4, width: width + 8, height: 220.33 },
    masks: [
      {
        x: x - 4,
        y: 286,
        width: width + 8,
        height: 82,
        reason: 'Нав-бар поверх карточек: 292,67–366,67, тень и свечение над ним с ≈286',
      },
      ...photoMasks(overlays),
    ],
  };
}

export const Search9319Card1: Story = {
  name: 'Поиск 1 (9319)',
  tags: ['visual'],
  args: { photos: photos('product-search-1', 4), price: '2 500 ₽', name: 'Штаны' },
  parameters: { visual: searchVisual('product-search-1') },
};

export const Search9319Card2: Story = {
  name: 'Поиск 2 (9319)',
  tags: ['visual'],
  args: { photos: photos('product-search-2', 4), price: '1 500 ₽', name: 'Штаны' },
  parameters: { visual: searchVisual('product-search-2') },
};

// ── Полосы фото: верх (углы, рамка, сердце, Hot) и низ (углы, рамка, скидка, точки) ─────────────
//
// В истории карточки целиком оверлеи тонут среди границ текста и рамки: сдвиг одного сердца на 4 px
// там проходил. Здесь та же карточка, но область — только полоса фото с оверлеями (внутренность фото
// под масками, как выше); контроль — в шапке файла. На 9319 низ фото под нав-баром и клавиатурой —
// только верх.

/** Полоса фото: верх — от рамки до низа сердца и Hot + 8; низ — от верха точек и скидки − 8. */
function stripVisual(fixture: string, strip: 'top' | 'bottom'): VisualParams {
  const overlays = overlaysOf(fixture);
  const { x, y, width, height } = overlays.photo;
  const middle = y + height / 2;
  const upper = overlays.badges.filter((badge) => badge.y < middle);
  const lower = overlays.badges.filter((badge) => badge.y >= middle);
  const heartBottom = overlays.heart
    ? overlays.heart.y + overlays.heart.size + overlays.heart.ring
    : y;
  const top =
    strip === 'top'
      ? y - 4
      : Math.min(overlays.pill?.box.y ?? y + height, ...lower.map((badge) => badge.y)) - 8;
  const bottom =
    strip === 'top'
      ? Math.max(heartBottom, ...upper.map((badge) => badge.y + badge.height)) + 8
      : y + height + 4;
  const masks = photoMasks(overlays);
  const { heart } = overlays;
  if (heart && heart.ring > 0) {
    // Сердце «в избранном» [9321] узкой полосой не сверяется: кольцо полупрозрачное, и фактура фото
    // под ним в стёртой фикстуре потеряна, а кольцо и свечение FavoriteButton и так расходятся
    // с эталоном по дуге (чужой компонент — в отчёте). Место сердца задаёт тот же код, что
    // у обычного сердца, — его сверяют полосы 9300, 9317, 9318, 9319.
    const pad = heart.ring + 2;
    masks.push({
      x: heart.x - pad,
      y: heart.y - pad,
      width: heart.size + 2 * pad,
      height: heart.size + 2 * pad,
      reason:
        'Сердце «в избранном»: фактура фото под полупрозрачным кольцом стёрта вместе с кольцом, ' +
        'кольцо и свечение FavoriteButton расходятся с эталоном (чужой компонент); место сердца ' +
        'сверяют полосы с обычным сердцем',
    });
  }
  return {
    ref: overlays.ref,
    place: { x, y, width },
    region: { x: x - 4, y: top, width: width + 8, height: bottom - top },
    masks,
  };
}

/** Та же карточка, что `base`, с областью-полосой фото. */
function strip(base: Story, fixture: string, which: 'top' | 'bottom'): Story {
  return {
    args: base.args,
    render: base.render,
    parameters: { visual: stripVisual(fixture, which) },
  };
}

export const Grid9300Card1Top: Story = {
  name: 'Сетка 1: верх фото (9300)',
  tags: ['visual'],
  ...strip(Grid9300Card1, 'product-grid-1', 'top'),
};
export const Grid9300Card1Bottom: Story = {
  name: 'Сетка 1: низ фото (9300)',
  tags: ['visual'],
  ...strip(Grid9300Card1, 'product-grid-1', 'bottom'),
};
export const Grid9300Card2Top: Story = {
  name: 'Сетка 2: верх фото (9300)',
  tags: ['visual'],
  ...strip(Grid9300Card2, 'product-grid-2', 'top'),
};
export const Grid9300Card2Bottom: Story = {
  name: 'Сетка 2: низ фото (9300)',
  tags: ['visual'],
  ...strip(Grid9300Card2, 'product-grid-2', 'bottom'),
};
export const Grid9300Card3Top: Story = {
  name: 'Сетка 3: верх фото, Hot (9300)',
  tags: ['visual'],
  ...strip(Grid9300Card3, 'product-grid-3', 'top'),
};
export const Grid9300Card3Bottom: Story = {
  name: 'Сетка 3: низ фото (9300)',
  tags: ['visual'],
  ...strip(Grid9300Card3, 'product-grid-3', 'bottom'),
};
export const Grid9300Card4Top: Story = {
  name: 'Сетка 4: верх фото (9300)',
  tags: ['visual'],
  ...strip(Grid9300Card4, 'product-grid-4', 'top'),
};
export const Grid9300Card4Bottom: Story = {
  name: 'Сетка 4: низ фото (9300)',
  tags: ['visual'],
  ...strip(Grid9300Card4, 'product-grid-4', 'bottom'),
};
export const Promo9318Card1Top: Story = {
  name: '«Акции» 1: верх фото (9318)',
  tags: ['visual'],
  ...strip(Promo9318Card1, 'product-promo-1', 'top'),
};
export const Promo9318Card1Bottom: Story = {
  name: '«Акции» 1: низ фото (9318)',
  tags: ['visual'],
  ...strip(Promo9318Card1, 'product-promo-1', 'bottom'),
};
export const Promo9318Card2Top: Story = {
  name: '«Акции» 2: верх фото (9318)',
  tags: ['visual'],
  ...strip(Promo9318Card2, 'product-promo-2', 'top'),
};
export const Promo9318Card2Bottom: Story = {
  name: '«Акции» 2: низ фото (9318)',
  tags: ['visual'],
  ...strip(Promo9318Card2, 'product-promo-2', 'bottom'),
};
export const Promo9318Card3Top: Story = {
  name: '«Акции» 3: верх фото (9318)',
  tags: ['visual'],
  ...strip(Promo9318Card3, 'product-promo-3', 'top'),
};
export const Promo9318Card3Bottom: Story = {
  name: '«Акции» 3: низ фото (9318)',
  tags: ['visual'],
  ...strip(Promo9318Card3, 'product-promo-3', 'bottom'),
};
export const Promo9318Card4Top: Story = {
  name: '«Акции» 4: верх фото (9318)',
  tags: ['visual'],
  ...strip(Promo9318Card4, 'product-promo-4', 'top'),
};
export const Promo9318Card4Bottom: Story = {
  name: '«Акции» 4: низ фото (9318)',
  tags: ['visual'],
  ...strip(Promo9318Card4, 'product-promo-4', 'bottom'),
};
export const Fav9321Card1Top: Story = {
  name: 'Избранное 1: верх фото (9321)',
  tags: ['visual'],
  ...strip(Fav9321Card1, 'product-fav-1', 'top'),
};
export const Fav9321Card1Bottom: Story = {
  name: 'Избранное 1: низ фото (9321)',
  tags: ['visual'],
  ...strip(Fav9321Card1, 'product-fav-1', 'bottom'),
};
export const Fav9321Card2Top: Story = {
  name: 'Избранное 2: верх фото, Hot (9321)',
  tags: ['visual'],
  ...strip(Fav9321Card2, 'product-fav-2', 'top'),
};
export const Fav9321Card2Bottom: Story = {
  name: 'Избранное 2: низ фото (9321)',
  tags: ['visual'],
  ...strip(Fav9321Card2, 'product-fav-2', 'bottom'),
};
export const Supplier9317Card1Top: Story = {
  name: 'Поставщик 1: верх фото (9317)',
  tags: ['visual'],
  ...strip(Supplier9317Card1, 'product-supplier-1', 'top'),
};
export const Supplier9317Card1Bottom: Story = {
  name: 'Поставщик 1: низ фото (9317)',
  tags: ['visual'],
  ...strip(Supplier9317Card1, 'product-supplier-1', 'bottom'),
};
export const Supplier9317Card2Top: Story = {
  name: 'Поставщик 2: верх фото (9317)',
  tags: ['visual'],
  ...strip(Supplier9317Card2, 'product-supplier-2', 'top'),
};
export const Supplier9317Card2Bottom: Story = {
  name: 'Поставщик 2: низ фото (9317)',
  tags: ['visual'],
  ...strip(Supplier9317Card2, 'product-supplier-2', 'bottom'),
};
export const Search9319Card1Top: Story = {
  name: 'Поиск 1: верх фото (9319)',
  tags: ['visual'],
  ...strip(Search9319Card1, 'product-search-1', 'top'),
};
export const Search9319Card2Top: Story = {
  name: 'Поиск 2: верх фото (9319)',
  tags: ['visual'],
  ...strip(Search9319Card2, 'product-search-2', 'top'),
};

// ── Состояния без эталона ─────────────────────────────────────────────────────────────────────

/** Название длиннее 2 строк — обрезка с … (§12.3 `product-name`). */
export const LongName: Story = {
  name: 'Длинное название',
  args: {
    photos: photos('product-grid-1', 5),
    name: 'Мужской спортивный костюм оверсайз из плотного футера с начёсом',
  },
  parameters: { visual: { place: { x: 10, y: 80.67, width: 180 } } satisfies VisualParams },
};

/** Без фото — статичная заглушка `placeholder` (§12.1). [уточнить] Скриншота нет. */
export const NoPhoto: Story = {
  name: 'Без фото',
  args: { photos: [] },
  parameters: { visual: { place: { x: 10, y: 80.67, width: 180 } } satisfies VisualParams },
};

/** Нажатие (§12.7): `pressable` на ссылке карточки — так выглядит `:active`. */
export const Pressed: Story = {
  name: 'Нажата',
  args: { photos: photos('product-grid-1', 5) },
  render: (args, { loaded }) => (
    <div className="[&_a]:scale-97 [&_a]:brightness-96">
      <ProductCard {...args} photos={erasedPhotos(args.photos, loaded)} />
    </div>
  ),
  parameters: { visual: { place: { x: 10, y: 80.67, width: 180 } } satisfies VisualParams },
};

/** Загрузка (§12.7): скелетон карточки. [уточнить] Скриншота нет. */
export const Loading: Story = {
  name: 'Загрузка',
  render: () => <ProductCardSkeleton className="w-180" />,
  parameters: { visual: { place: { x: 10, y: 80.67 } } satisfies VisualParams },
};
