// Истории CategoryTile и CategoryGrid: плитки разделов на главной [9294] и в каталоге [9297].
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { CategoryGrid, CategoryTile, CategoryTileSkeleton } from './CategoryTile.tsx';

/** Картинка плитки из фикстур (visual/fixtures.manifest.ts). */
const img = (name: string) => <img src={`/fixtures/${name}.png`} alt="" />;

/**
 * Плитки по порядку (TEXTS.md «Плитки (9294, 9297)»). У «Нового Года» картинки нет — заглушка.
 * Ряды 5 и дальше под нав-баром и ниже кадра: без картинок.
 */
const TILES: Array<{ label: string; home?: string; catalog?: string }> = [
  { label: 'Поставщики', home: 'tile-suppliers-home', catalog: 'tile-suppliers' },
  { label: 'Акции', home: 'tile-promo-home', catalog: 'tile-promo' },
  { label: 'Новый Год' },
  { label: 'Женщинам', home: 'tile-women-home', catalog: 'tile-women' },
  { label: 'Мужчинам', home: 'tile-men-home', catalog: 'tile-men' },
  { label: 'Одежда для детей', home: 'tile-kids-home', catalog: 'tile-kids' },
  // Третий ряд главной (с 666,33) — под нав-баром и за кадром: картинки каталога (масштаб 1,047).
  { label: 'Обувь', home: 'tile-shoes', catalog: 'tile-shoes' },
  { label: 'Сумки', home: 'tile-bags', catalog: 'tile-bags' },
  { label: 'Головные уборы', home: 'tile-hats', catalog: 'tile-hats' },
  { label: 'Текстиль', home: 'tile-textile', catalog: 'tile-textile' },
  { label: 'Аксессуары', home: 'tile-accessories', catalog: 'tile-accessories' },
  { label: 'Игрушки', home: 'tile-toys', catalog: 'tile-toys' },
  { label: 'Товары для дома' },
  { label: 'Косметика и парфюмерия' },
  { label: 'Канцтовары' },
];

const meta = {
  title: 'Cards/CategoryTile',
  component: CategoryTile,
  args: { children: 'Поставщики', image: img('tile-suppliers') },
  argTypes: { image: { control: false } },
  // Одиночная плитка — в первой колонке каталога [9297]: 18 × 88,33, ширина 113,33.
  parameters: {
    visual: { place: { x: 18, y: 88.33, width: 113.33 } } satisfies VisualParams,
  },
} satisfies Meta<typeof CategoryTile>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Сетка главной [9294], §12.5: с 365, колонки по 118,67 через 7, поля 10, ряды через 8.
 * Видна до нав-бара (верх 628,67): область — 359–626, ниже — BottomNav другой группы и ряды под
 * ним. Сверху в область заходит тень InfoCard (карточка кончается на 351) — только цвет.
 *
 * Подписи эталона из фикстур стёрты (`erase`, visual/lib/inpaint.ts): подпись компонента
 * сверяется честно, со скрытыми подписями история даёт FAIL (p95 30 px, в допуске 84 %).
 * Остаточные расхождения (p95 0,75 / 0,67): глифы iOS и Chrome расходятся по ширине на ≈0,5 px
 * (двоение края отдельных букв, у «Женщинам» — и выносного «щ»); масштаб подписи главной —
 * `cqw` (см. CategoryTile). Тени плиток — ±3 уровня.
 */
export const HomeGrid9294: Story = {
  name: 'Сетка главной (9294)',
  tags: ['visual'],
  render: () => (
    <CategoryGrid variant="home">
      {TILES.map((t) => (
        <CategoryTile key={t.label} image={t.home ? img(t.home) : undefined}>
          {t.label}
        </CategoryTile>
      ))}
    </CategoryGrid>
  ),
  parameters: {
    visual: {
      ref: '9294',
      place: { x: 0, y: 365, width: 390 },
      region: { x: 4, y: 359, width: 382, height: 267 },
    } satisfies VisualParams,
  },
};

/**
 * Сетка каталога [9297], §12.5: с 88,33, колонки по 113,33 через 7, поля 18, ряды 136 + 8.
 * Область — 82,33–626: выше — поиск (низ 67,33, тень до ≈87 — только цвет), ниже — нав-бар.
 * Подписи эталона из фикстур стёрты, как у сетки главной; остаток — p95 0,33 (со скрытыми
 * подписями — FAIL, p95 28 px).
 */
export const CatalogGrid9297: Story = {
  name: 'Сетка каталога (9297)',
  tags: ['visual'],
  render: () => (
    <CategoryGrid variant="catalog">
      {TILES.map((t) => (
        <CategoryTile key={t.label} image={t.catalog ? img(t.catalog) : undefined}>
          {t.label}
        </CategoryTile>
      ))}
    </CategoryGrid>
  ),
  parameters: {
    visual: {
      ref: '9297',
      place: { x: 0, y: 88.33, width: 390 },
      region: { x: 4, y: 82.33, width: 382, height: 543.67 },
    } satisfies VisualParams,
  },
};

/** Плитка с картинкой (каталог). */
export const WithImage: Story = { name: 'С картинкой' };

/** Без картинки [9294, 9297 «Новый Год»]: заливка `placeholder`. */
export const Placeholder: Story = {
  name: 'Без картинки',
  args: { children: 'Новый Год', image: undefined },
};

/** Подпись длиннее двух строк обрезается многоточием [9297 «Косметика и парфюмер…»]. */
export const LongLabel: Story = {
  name: 'Длинная подпись',
  args: { children: 'Косметика и парфюмерия', image: undefined },
};

/** Нажатие (§12.7): `pressable` — scale(.97) + brightness(.96). */
export const Pressed: Story = {
  name: 'Нажата',
  args: { className: 'scale-97 brightness-96' },
};

/** [уточнить] Загрузка (§12.7): скелетоны плиток с шиммером, скриншота нет. */
export const Loading: Story = {
  name: 'Загрузка',
  render: () => (
    <CategoryGrid variant="catalog" aria-busy>
      {Array.from({ length: 6 }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: заготовки без данных, порядок не меняется.
        <CategoryTileSkeleton key={i} />
      ))}
    </CategoryGrid>
  ),
  parameters: {
    visual: { place: { x: 0, y: 88.33, width: 390 } } satisfies VisualParams,
  },
};
