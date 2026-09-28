// Истории экрана «Товар» (этап 3.4): товар [9301], он же прокручен на 437 [9302] и шторка
// «Контакты поставщика» поверх прокрученной страницы [9303] — шаблон в ScreenStory (+ BottomNav,
// таб каталога), сверка всего кадра. Контент — как на эталонах, тексты — TEXTS.md «Товар
// и контакты», «Назад». Фото — вырезка галереи 9301 (product-gallery-1, открыто второе фото
// из пяти); оверлеи эталона стирает загрузчик, внутренняя область фото закрыта масками, как
// в историях ProductGallery.
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  erasedFixtureUrls,
  PHOTO_OVERLAYS,
  photoMasks,
} from '../../../visual/fixtures-manifest/product.ts';
import { ProductGallery, ProductGallerySkeleton } from '../../cards/ProductGallery.tsx';
import { SupplierContactsSheet } from '../../sheets/ContactRow.tsx';
import { ScreenStory } from '../_layout/ScreenStory.tsx';
import { screenVisual } from '../_layout/screen-visual.ts';
import { ProductScreen } from './ProductScreen.tsx';

/** Пять фото, второе — вырезка из эталона; остальные слайды не видны. */
const PHOTOS = [
  '/fixtures/product-grid-1.webp',
  '/fixtures/product-gallery-1.webp',
  '/fixtures/product-gallery-1.webp',
  '/fixtures/product-gallery-1.webp',
  '/fixtures/product-gallery-1.webp',
];

/** Прокрутка 9302 относительно 9301 (visual/refs.manifest.ts). */
const SCROLL_9302 = 437;

const GALLERY_OVERLAYS = PHOTO_OVERLAYS['product-gallery-1'];
if (!GALLERY_OVERLAYS) throw new Error('Нет оверлеев product-gallery-1');

/** Маски внутренней области фото галереи; `dy` — сдвиг прокрученной страницы. */
const galleryMasks = (dy = 0) =>
  photoMasks(GALLERY_OVERLAYS).map((mask) => ({ ...mask, y: mask.y + dy }));

const SUPPLIER = {
  label: 'Поставщик',
  name: 'Женская и мужская одежда',
  contactsLabel: 'Контакты поставщика',
  assortmentLabel: 'Ассортимент поставщика',
};

const meta = {
  title: 'Screens/Product',
  component: ProductScreen,
  args: {
    title: 'Рубашка',
    backLabel: 'Назад',
    favorite: { pressed: false, 'aria-label': 'В избранное' },
    gallery: null,
    price: '1 700 ₽',
    description: { label: 'Описание', text: 'Единый размер 48-50-52-54-56' },
    supplier: SUPPLIER,
  },
  argTypes: { gallery: { control: false } },
  loaders: [async () => ({ erased: await erasedFixtureUrls(PHOTOS) })],
  render: (args, { loaded }) => {
    const erased = (loaded.erased ?? {}) as Record<string, string>;
    return (
      <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
        <ProductScreen
          {...args}
          gallery={
            <ProductGallery
              photos={PHOTOS.map((url) => erased[url] ?? url)}
              alt="Рубашка"
              startIndex={1}
            />
          }
        />
      </ScreenStory>
    );
  },
} satisfies Meta<typeof ProductScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Товар «Рубашка» [9301]: шапка B, галерея (открыто второе фото), под нав-баром — PriceCard.
 */
export const Product9301: Story = {
  name: 'Товар (9301)',
  tags: ['visual'],
  parameters: { visual: screenVisual('9301', { masks: galleryMasks() }) },
};

/**
 * Товар, прокручено на 437 [9302]: низ галереи, PriceCard, «Описание», «Поставщик» и низ
 * страницы — 159,67 от «Поставщика» до низа кадра.
 */
export const Product9302: Story = {
  name: 'Товар, прокручено (9302)',
  tags: ['visual'],
  parameters: { visual: screenVisual('9302', { masks: galleryMasks(-SCROLL_9302) }) },
};

/**
 * Шторка «Контакты поставщика» поверх товара [9303]: страница под подложкой прокручена, как на
 * 9302 (refs.manifest), и размыта (blur 8, §12.1 `backdrop`). Остаток (review.png просмотрен):
 * цвет p95 ≈43 — фото галереи под подложкой: на эталоне открыто другое фото, темнее (фикстуры
 * нет); раскладка страницы под подложкой совпадает (цена, «Описание», «Поставщик»).
 */
export const Contacts9303: Story = {
  name: 'Контакты поставщика (9303)',
  tags: ['visual'],
  render: (args, { loaded }) => {
    const erased = (loaded.erased ?? {}) as Record<string, string>;
    return (
      <ScreenStory
        nav={{ active: 'catalog', favoritesCount: 0 }}
        sheet={
          <SupplierContactsSheet
            open
            title="Контакты поставщика"
            supplierName="Женская и мужская одежда"
            contacts={[{ type: 'telegram', label: 'telegram', value: 'https://t.me/saladin113' }]}
          />
        }
      >
        <ProductScreen
          {...args}
          gallery={
            <ProductGallery
              photos={PHOTOS.map((url) => erased[url] ?? url)}
              alt="Рубашка"
              startIndex={1}
            />
          }
        />
      </ScreenStory>
    );
  },
  parameters: { visual: screenVisual('9303', { scrollY: SCROLL_9302 }) },
};

/** Товар в избранном: сердце в шапке залито (`pressed`). [уточнить] Скриншота нет. */
export const Favorite: Story = {
  name: 'В избранном',
  args: { favorite: { pressed: true, 'aria-label': 'В избранное' } },
};

/** Старая цена рядом с ценой (§19 п. 32). [ждём скрин] */
export const OldPriceShown: Story = {
  name: 'Со старой ценой',
  args: { price: '999 ₽', oldPrice: '1 500 ₽' },
};

/** Загрузка (§12.7): скелетоны галереи и цены, заголовка ещё нет. [уточнить] Скриншота нет. */
export const Loading: Story = {
  name: 'Загрузка',
  args: { title: '', price: undefined, description: undefined, supplier: undefined },
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <ProductScreen {...args} gallery={<ProductGallerySkeleton />} />
    </ScreenStory>
  ),
};

/** Товара нет (наша заглушка, TEXTS.md): текст вместо страницы. [уточнить] */
export const NotFound: Story = {
  name: 'Товар не найден',
  args: { title: '', stateText: 'Товар не найден. Возможно, его убрали из каталога.' },
};
