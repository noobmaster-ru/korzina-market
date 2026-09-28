// Истории SubcategoryList / SubcategoryRow: карточка-список подкатегорий на экране категории
// [9299 «Женщинам»; 9298 «Мужчинам» — тот же экран, прокручен на 72,67].
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { SubcategoryList, SubcategoryRow, SubcategoryRowSkeleton } from './SubcategoryList.tsx';

/** Миниатюра из фикстур (visual/fixtures-manifest/home-catalog.ts). */
const img = (name: string) => <img src={`/fixtures/${name}.png`} alt="" />;

/**
 * Подкатегории — контент каталога (TEXTS.md «Категория (9298, 9299)»). Строки ниже нав-бара
 * (верх 628,67) — без картинок: в сравнение не идут.
 */
const WOMEN: Array<[string, string | undefined]> = [
  ['Блузки и рубашки', 'subcat-blouses'],
  ['Большие размеры', undefined],
  ['Нижнее белье', undefined],
  ['Платья', 'subcat-dresses'],
  ['Пляжная одежда', 'subcat-beachwear'],
  ['Футболки и топы', undefined],
];

const MEN: Array<[string, string | undefined]> = [
  ['Одежда для пляжа', undefined],
  ['Костюмы', 'subcat-suits'],
  ['Брюки и джинсы', 'subcat-trousers'],
  ['Футболки', 'subcat-tshirts'],
  ['Джемперы и кардиганы', 'subcat-jumpers'],
  ['Рубашки', 'subcat-shirts'],
  ['Толстовки, свитшоты, худи', undefined],
];

function List({ rows }: { rows: Array<[string, string | undefined]> }) {
  return (
    <SubcategoryList>
      <SubcategoryRow variant="all">Все товары</SubcategoryRow>
      {rows.map(([label, image]) => (
        <SubcategoryRow key={label} image={image ? img(image) : undefined}>
          {label}
        </SubcategoryRow>
      ))}
    </SubcategoryList>
  );
}

const meta = {
  title: 'Cards/SubcategoryList',
  component: SubcategoryList,
  args: { children: null },
  argTypes: { children: { control: false } },
  // Карточка — как на 9299: 14–376 с 137 (§12.5 «Категория»).
  parameters: {
    visual: { place: { x: 14, y: 137, width: 362 } } satisfies VisualParams,
  },
} satisfies Meta<typeof SubcategoryList>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * «Женщинам» [9299]: карточка с 137, строки 159,67 + 78·k. Область — 131–626: выше — кнопка
 * «назад» и заголовок (тень кнопки до ≈135 — только цвет), ниже — нав-бар.
 * Остаток (p95 0,47): форма глифов iOS и Chrome; тень карточки — ±2 уровня.
 */
export const Women9299: Story = {
  name: 'Категория (9299)',
  tags: ['visual'],
  render: () => <List rows={WOMEN} />,
  parameters: {
    visual: {
      ref: '9299',
      place: { x: 14, y: 137, width: 362 },
      region: { x: 8, y: 131, width: 374, height: 495 },
    } satisfies VisualParams,
  },
};

/**
 * «Мужчинам» [9298]: тот же экран, прокручен на 72,67 (refs.manifest) — карточка с 64,33,
 * «Джемперы и кардиганы» в 2 строки. Область — 58,33–626.
 */
export const Men9298: Story = {
  name: 'Категория, прокручено (9298)',
  tags: ['visual'],
  render: () => <List rows={MEN} />,
  parameters: {
    visual: {
      ref: '9298',
      place: { x: 14, y: 137, width: 362 },
      scrollY: 72.67,
      region: { x: 8, y: 58.33, width: 374, height: 567.67 },
    } satisfies VisualParams,
  },
};

/** Нажатие строки (§12.7): `pressable` — scale(.97) + brightness(.96). */
export const PressedRow: Story = {
  name: 'Строка нажата',
  render: () => (
    <SubcategoryList>
      <SubcategoryRow variant="all">Все товары</SubcategoryRow>
      <SubcategoryRow image={img('subcat-blouses')} className="scale-97 brightness-96">
        Блузки и рубашки
      </SubcategoryRow>
      <SubcategoryRow>Большие размеры</SubcategoryRow>
    </SubcategoryList>
  ),
};

/** [уточнить] Загрузка (§12.7): строки-скелетоны, скриншота нет. */
export const Loading: Story = {
  name: 'Загрузка',
  render: () => (
    <SubcategoryList aria-busy>
      {Array.from({ length: 5 }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: заготовки без данных, порядок не меняется.
        <SubcategoryRowSkeleton key={i} />
      ))}
    </SubcategoryList>
  ),
};
