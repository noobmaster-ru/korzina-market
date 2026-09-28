// Истории ProductGallery и страницы товара ниже шапки: галерея [9301], её низ на прокрученной
// странице [9302] и композиции «галерея + PriceCard» (9301) и «страница ниже галереи» (9302)
// с PriceCard, SectionCard и SupplierBlock на своих местах. Фото — вырезка галереи 9301
// (product-gallery-1); на 9301 открыто второе фото из пяти. Из вырезки загрузчик стирает пилюлю
// точек и углы за скруглением рамки (`erasedFixtureUrls`), внутренняя область фото закрыта масками
// (`photoMasks`): открыты рамка с углами, полоса 4 px вдоль неё и пилюля ± 6. Контроль: скругление
// 12 вместо 22, галерея без рамки или без точек — FAIL.
//
// Остаточные расхождения (review.png и границы просмотрены): на 9301 max ≈150 px — тени кнопок
// шапки (IconButton до ≈85) над верхом галереи, шапки в истории нет (доля — десятые процента);
// на 9302 — ширина текста имени поставщика и кнопок (трекинг — [уточнить], SupplierBlock.tsx).
// Тень галереи мягкая и в метрику границ почти не попадает, но без неё белая рамка галереи на
// светлом фоне пропадает — история без тени даёт FAIL. Цвет (яркость, эталон / кадр): сбоку
// (1; 300) 230 / 234, (1; 500) 228 / 232; под галереей (195; 607) 218 / 212; на верху PriceCard
// (100; 617) 228 / 229.
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  erasedFixtureUrls,
  PHOTO_OVERLAYS,
  photoMasks,
} from '../../visual/fixtures-manifest/product.ts';
import type { VisualParams } from '../../visual/harness/shared.ts';
import type { CarouselPhoto } from '../lib/photo.tsx';
import { PriceCard } from './PriceCard.tsx';
import { ProductGallery, ProductGallerySkeleton } from './ProductGallery.tsx';
import { SectionCard, SectionText } from './SectionCard.tsx';
import { SupplierBlock } from './SupplierBlock.tsx';

/** Пять фото, второе — вырезка из эталона; остальные слайды не видны. */
const PHOTOS = [
  '/fixtures/product-grid-1.webp',
  '/fixtures/product-gallery-1.webp',
  '/fixtures/product-gallery-1.webp',
  '/fixtures/product-gallery-1.webp',
  '/fixtures/product-gallery-1.webp',
];

/** Адреса фото истории: фикстуры — строки (источников `<picture>` у историй нет). */
function photoUrls(list: readonly CarouselPhoto[]): string[] {
  return list.filter((photo): photo is string => typeof photo === 'string');
}

/** Адреса фикстур → стёртые загрузчиком (blob:). */
function erasedPhotos(list: readonly CarouselPhoto[], loaded: Record<string, unknown>): string[] {
  const map = (loaded.erased ?? {}) as Record<string, string>;
  return photoUrls(list).map((url) => map[url] ?? url);
}

const meta = {
  title: 'Cards/ProductGallery',
  component: ProductGallery,
  args: { photos: PHOTOS, alt: 'Рубашка', startIndex: 1 },
  // Фикстуры без оверлеев эталона — до рендера: декоратор кадра ждёт уже готовые картинки.
  loaders: [
    async ({ args }) => ({ erased: await erasedFixtureUrls(photoUrls(args.photos ?? [])) }),
  ],
  render: (args, { loaded }) => (
    <ProductGallery {...args} photos={erasedPhotos(args.photos, loaded)} />
  ),
} satisfies Meta<typeof ProductGallery>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Галерея 14–376 × 72,67–604,67 (замер 9301). */
const GALLERY = { x: 14, y: 72.67 };
/** Прокрутка 9302 относительно 9301 (refs.manifest.ts). */
const SCROLL_9302 = 437;

const GALLERY_OVERLAYS = PHOTO_OVERLAYS['product-gallery-1'];
if (!GALLERY_OVERLAYS) throw new Error('Нет оверлеев product-gallery-1');

/** Маски внутренней области фото галереи; `dy` — сдвиг для прокрученного 9302. */
const galleryMasks = (dy = 0) =>
  photoMasks(GALLERY_OVERLAYS).map((mask) => ({ ...mask, y: mask.y + dy }));

/** Нав-бар 628,67–702,67 (§12.5) и низ экрана: под баром — продолжение страницы. */
const NAV_MASK = {
  x: 0,
  y: 628.67,
  width: 390,
  height: 90,
  reason: 'Нав-бар 628,67–702,67 и низ экрана: страница под баром (бар — BottomNav)',
};

/**
 * Галерея [9301]. Область — галерея ± 4, снизу до 612: с 614,67 начинается PriceCard, на
 * которую падает тень галереи (её сверяет композиция ниже).
 */
export const Gallery9301: Story = {
  name: 'Галерея (9301)',
  tags: ['visual'],
  parameters: {
    visual: {
      ref: '9301',
      place: GALLERY,
      region: { x: 10, y: 68.67, width: 370, height: 543.33 },
      masks: galleryMasks(),
    } satisfies VisualParams,
  },
};

/** Низ галереи на прокрученной странице [9302]: 14–376 × до 167,67. */
export const Gallery9302: Story = {
  name: 'Галерея, прокручено (9302)',
  tags: ['visual'],
  parameters: {
    visual: {
      ref: '9302',
      place: { x: GALLERY.x, y: GALLERY.y - SCROLL_9302 },
      region: { x: 10, y: 0, width: 370, height: 171.67 },
      masks: galleryMasks(-SCROLL_9302),
    } satisfies VisualParams,
  },
};

/**
 * Страница товара ниже шапки (§12.5 «Товар»): галерея, через 10 PriceCard (18–372), через 11,67
 * «Описание» и «Поставщик» (16–374). Замеры 9302: галерея до 167,67, PriceCard 177,67–237,67,
 * «Описание» 249,33–365,33, «Поставщик» 377–559 (+437 для 9301). Тексты — TEXTS.md и контент
 * товара со скриншота. Отступ снизу — чтобы страница прокручивалась на 437, как на 9302.
 */
function ProductPage({ photos }: { photos: string[] }) {
  return (
    <div className="flex flex-col items-center pt-[72.67px] pb-400">
      <ProductGallery photos={photos} alt="Рубашка" startIndex={1} />
      <PriceCard className="mt-10">1 700 ₽</PriceCard>
      <SectionCard label="Описание" className="mt-[11.67px] w-358">
        <SectionText>Единый размер 48-50-52-54-56</SectionText>
      </SectionCard>
      <SupplierBlock
        className="mt-[11.67px] w-358"
        label="Поставщик"
        name="Женская и мужская одежда"
        contactsLabel="Контакты поставщика"
        assortmentLabel="Ассортимент поставщика"
      />
    </div>
  );
}

/**
 * Галерея + PriceCard [9301]: от PriceCard над нав-баром видна полоса 614,67–628,67 с тенью
 * галереи на ней; остальное — под баром (маска). Шапка (кнопки, заголовок) — не здесь.
 */
export const Page9301: Story = {
  name: 'Страница: галерея + PriceCard (9301)',
  tags: ['visual'],
  render: (args, { loaded }) => <ProductPage photos={erasedPhotos(args.photos, loaded)} />,
  parameters: {
    visual: {
      ref: '9301',
      region: { x: 0, y: 66, width: 390, height: 652.67 },
      masks: [NAV_MASK, ...galleryMasks()],
    } satisfies VisualParams,
  },
};

/** Страница ниже галереи [9302]: та же страница, прокрученная на 437. */
export const Page9302: Story = {
  name: 'Страница ниже галереи (9302)',
  tags: ['visual'],
  render: (args, { loaded }) => <ProductPage photos={erasedPhotos(args.photos, loaded)} />,
  parameters: {
    visual: {
      ref: '9302',
      scrollY: SCROLL_9302,
      masks: [NAV_MASK, ...galleryMasks(-SCROLL_9302)],
    } satisfies VisualParams,
  },
};

/** Одно фото — без точек (PhotoDots не рисуется при count < 2). [уточнить] Скриншота нет. */
export const SinglePhoto: Story = {
  name: 'Одно фото',
  args: { photos: ['/fixtures/product-gallery-1.webp'], startIndex: 0 },
  parameters: { visual: { place: GALLERY } satisfies VisualParams },
};

/** Без фото — статичная заглушка `placeholder` (§12.1). [уточнить] Скриншота нет. */
export const NoPhoto: Story = {
  name: 'Без фото',
  args: { photos: [], startIndex: 0 },
  parameters: { visual: { place: GALLERY } satisfies VisualParams },
};

/**
 * Загрузка (§12.7 loading): скелетон с шиммером на месте галереи — тот же бокс 362 × 532, рамка
 * и скругление. [уточнить] Скриншота нет.
 */
export const Loading: Story = {
  name: 'Загрузка',
  render: () => <ProductGallerySkeleton />,
  parameters: { visual: { place: GALLERY } satisfies VisualParams },
};
