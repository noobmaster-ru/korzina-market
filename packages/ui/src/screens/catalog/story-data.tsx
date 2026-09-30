// Данные историй группы «catalog» (этап 2, шаг 3): контент эталонов 9297/9328 (плитки)
// и 9299/9298, 9447 (подкатегории). Тексты — TEXTS.md «Плитки (9294, 9297)» и «Категория (9298, 9299)»;
// картинки — фикстуры, вырезанные из эталонов (visual/fixtures.manifest.ts,
// visual/fixtures-manifest/home-catalog.ts и screens-catalog.ts). Только для историй.
import { CategoryTile } from '../../cards/CategoryTile.tsx';
import { SubcategoryRow } from '../../cards/SubcategoryList.tsx';

/** Картинка из фикстур стенда. */
export const fixtureImg = (file: string) => <img src={`/fixtures/${file}`} alt="" />;

/** Плитки каталога по порядку; `image` — файл фикстуры, у «Нового Года» картинки нет. */
export const CATALOG_TILES: ReadonlyArray<{ label: string; image?: string }> = [
  { label: 'Поставщики', image: 'tile-suppliers.png' },
  { label: 'Акции', image: 'tile-promo.png' },
  { label: 'Новый Год' },
  { label: 'Женщинам', image: 'tile-women.png' },
  { label: 'Мужчинам', image: 'tile-men.png' },
  { label: 'Одежда для детей', image: 'tile-kids.png' },
  { label: 'Обувь', image: 'tile-shoes.png' },
  { label: 'Сумки', image: 'tile-bags.png' },
  { label: 'Головные уборы', image: 'tile-hats.png' },
  { label: 'Текстиль', image: 'tile-textile.png' },
  { label: 'Аксессуары', image: 'tile-accessories.png' },
  { label: 'Игрушки', image: 'tile-toys.png' },
  // Пятый ряд (664,33–800,33) — под нав-баром и ниже кадра.
  { label: 'Товары для дома' },
  { label: 'Косметика и парфюмерия' },
  { label: 'Канцтовары' },
];

export const catalogTiles = () =>
  CATALOG_TILES.map((t) => (
    <CategoryTile key={t.label} image={t.image ? fixtureImg(t.image) : undefined}>
      {t.label}
    </CategoryTile>
  ));

type Row = readonly [label: string, image?: string];

/** «Женщинам» [9299]: строки с 159,67, шаг 78. */
export const WOMEN_ROWS: readonly Row[] = [
  ['Блузки и рубашки', 'subcat-blouses.png'],
  ['Большие размеры'],
  ['Нижнее белье'],
  ['Платья', 'subcat-dresses.png'],
  ['Пляжная одежда', 'subcat-beachwear.png'],
  ['Футболки и топы'],
];

/** «Мужчинам» [9298]: тот же экран, прокручен на 72,67. */
export const MEN_ROWS: readonly Row[] = [
  ['Одежда для пляжа'],
  ['Костюмы', 'subcat-suits.png'],
  ['Брюки и джинсы', 'subcat-trousers.png'],
  ['Футболки', 'subcat-tshirts.png'],
  ['Джемперы и кардиганы', 'subcat-jumpers.png'],
  ['Рубашки', 'subcat-shirts.png'],
  ['Толстовки, свитшоты, худи'],
];

/** «Новый Год» [9447]: одна подкатегория, без картинки — плейсхолдер. */
export const NEW_YEAR_ROWS: readonly Row[] = [['Аксессуары']];

export const subcategoryRows = (rows: readonly Row[]) => [
  <SubcategoryRow key="all" variant="all">
    Все товары
  </SubcategoryRow>,
  ...rows.map(([label, image]) => (
    <SubcategoryRow key={label} image={image ? fixtureImg(image) : undefined}>
      {label}
    </SubcategoryRow>
  )),
];
