// Истории SupplierList / SupplierRow (§12.7): список поставщиков 9314, прокрученный список 9316
// и список в «Избранном» 9322 — со сверкой; загрузка, пустое описание и нажатие — без тега.
// Имена и описания — как на скриншотах (контент каталога), аватары — фикстуры из эталонов.
//
// Остаточные расхождения (review.png и карты границ просмотрены; p95 0,33–0,75):
// - эмодзи в имени: в истории увеличены под WebKit iOS (см. Emoji), кластер точек у «3️⃣4️⃣» —
//   глифы эмодзи Chrome и iOS рисуют по-разному;
// - тень карточки-списка — подбор по профилю (SupplierList), цвет полей страницы ±3–5 уровней;
// - 9322: верх карточки на эталоне голубее (свечение активного таба над ней) и розовые свечения
//   сердец темнее наших — color p95 17, границы совпадают;
// - max 19–26 px — одиночные точки фото аватаров у края рамки (фикстура без рамки).
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import {
  SupplierList,
  SupplierRow,
  type SupplierRowProps,
  SupplierRowSkeleton,
} from './SupplierList.tsx';

const meta = {
  title: 'Cards/SupplierList',
  component: SupplierList,
  args: { children: null },
} satisfies Meta<typeof SupplierList>;

export default meta;
type Story = StoryObj<typeof meta>;

type Row = Pick<SupplierRowProps, 'name' | 'description' | 'avatarSrc'>;

const fixture = (name: string) => `/fixtures/${name}.png`;

/**
 * Эмодзи в имени — системным шрифтом. Эталон снят в WebKit на iOS: там глиф эмодзи крупнее, чем
 * в Chrome на macOS при том же размере шрифта, — 20,67 против 17,33, и шаг 23 при глифе 20,67
 * (9314: «2️⃣» 108,33–129, «🅰️» 131,33–152, «3️⃣» 162,33–183, «4️⃣» 185,33–206), у Chrome шаг
 * равен глифу. В приложении это делает сам WebKit, а в истории каждый эмодзи увеличен в 1,19
 * раза и получил поля 1,17, чтобы строка переносилась и стояла, как на эталоне (иначе
 * «2️⃣🅰️-3️⃣4️⃣» помещается в 1-ю строку).
 */
function Emoji({ children }: { children: string }) {
  return <span className="mx-[1.17px] text-[1.19em]">{children}</span>;
}

/** Строки 9314 (5-я закрыта нав-баром, её аватара в фикстурах нет — плейсхолдер вне области). */
const ROWS_9314: Row[] = [
  {
    name: 'К Б 2А-34 Женская одежда ISMAT',
    description: 'Прямой поставщик ТК Садовод КОРПУС Б 2А-34',
    avatarSrc: fixture('supplier-avatar-square'),
  },
  {
    name: (
      <>
        MAZARINI К/Б <Emoji>2️⃣</Emoji>
        <Emoji>🅰️</Emoji>-<Emoji>3️⃣</Emoji>
        <Emoji>4️⃣</Emoji>
      </>
    ),
    avatarSrc: fixture('supplier-avatar-9314-2'),
  },
  { name: 'MARELLA КБ 2Г-11 САДОВОД', avatarSrc: fixture('supplier-avatar-9314-3') },
  { name: 'Salimjon | Женская одежда', avatarSrc: fixture('supplier-avatar-9314-4') },
  { name: 'MELADO | Женская одежда', avatarSrc: null },
];

/** Строки 9316: 7-я — без аватара (плейсхолдер `store`), 8-я закрыта нав-баром. */
const ROWS_9316: Row[] = [
  { name: 'VIBESHOP', avatarSrc: fixture('supplier-avatar-9316-1') },
  { name: 'Somoniyon | Женская одежда', avatarSrc: fixture('supplier-avatar-9316-2') },
  { name: '1000 мелочей!', avatarSrc: fixture('supplier-avatar-9316-3') },
  { name: 'MARS | Мужская одежда', avatarSrc: fixture('supplier-avatar-9316-4') },
  { name: 'Модный Путь | Женская одежда |', avatarSrc: fixture('supplier-avatar-9316-5') },
  {
    name: (
      <>
        Твой Стиль <Emoji>🎀</Emoji>
      </>
    ),
    avatarSrc: fixture('supplier-avatar-9316-6'),
  },
  { name: '1001 мелочей. Посуда', avatarSrc: null },
  { name: '1000 мелочей', avatarSrc: null },
];

/** Строки 9322 — те же поставщики, что 1–2 в 9314, оба в избранном. */
const ROWS_9322: Row[] = [
  { ...(ROWS_9314[0] as Row), avatarSrc: fixture('supplier-avatar-9322-1') },
  { ...(ROWS_9314[1] as Row), avatarSrc: fixture('supplier-avatar-9322-2') },
];

function rows(list: Row[], favorite = false) {
  return list.map((row, index) => (
    <SupplierRow
      // biome-ignore lint/suspicious/noArrayIndexKey: статичные данные истории
      key={index}
      {...row}
      favorite={favorite}
      favoriteLabel="В избранное"
    />
  ));
}

/**
 * Поставщики [9314]: карточка 10–380 с 200,67. Строка 1 — 98 (описание в 2 строки), дальше
 * по 96: рамки аватаров 223,33 / 320,33 / 416,33 / 512,33, сердца 237,33 / 334,33 / 430,33 /
 * 526,33. Область — до 606: ниже 5-я строка уходит под нав-бар (верх 628,67), а над ним
 * лежит его тень.
 */
export const List9314: Story = {
  name: 'Список (9314)',
  tags: ['visual'],
  args: { children: rows(ROWS_9314) },
  parameters: {
    visual: {
      ref: '9314',
      place: { x: 10, y: 200.67, width: 370 },
      region: { x: 4, y: 194.67, width: 382, height: 606 - 194.67 },
    } satisfies VisualParams,
  },
};

/**
 * Прокручено [9316]: смещение к 9314 не определить (другие поставщики, §refs.manifest), поэтому
 * список поставлен по строкам: центр 1-й строки — 45,67 (сердце 24,67–66,67), строки по 96,
 * верх карточки — выше кадра (−11). Область — до 626: 7-я строка (плейсхолдер) видна до
 * нав-бара (628,67).
 */
export const List9316: Story = {
  name: 'Список, прокручено (9316)',
  tags: ['visual'],
  args: { children: rows(ROWS_9316) },
  parameters: {
    visual: {
      ref: '9316',
      place: { x: 10, y: -11, width: 370 },
      region: { x: 4, y: 0, width: 382, height: 626 },
    } satisfies VisualParams,
  },
};

/**
 * Избранное, таб «Поставщики» [9322]: карточка 10–380 × 144,33–356, оба сердца активны.
 * Область — карточка с тенью; над ней — свечение активного таба (SegmentedTabs, в истории его
 * нет): верх карточки на эталоне голубее (#EBF4FD против #FDFDFE) — цвет, не граница.
 */
export const Favorites9322: Story = {
  name: 'Избранное (9322)',
  tags: ['visual'],
  args: { children: rows(ROWS_9322, true) },
  parameters: {
    visual: {
      ref: '9322',
      place: { x: 10, y: 144.33, width: 370 },
      region: { x: 4, y: 138.33, width: 382, height: 364 - 138.33 },
    } satisfies VisualParams,
  },
};

/** Без аватара и описания: плейсхолдер `store`, имя в 1 строку; строка — 96. */
export const Placeholder: Story = {
  name: 'Без аватара',
  args: {
    children: rows([
      { name: '1001 мелочей. Посуда', avatarSrc: null },
      { name: 'VIBESHOP', avatarSrc: null },
    ]),
  },
  parameters: { visual: { place: { x: 10, y: 20, width: 370 } } satisfies VisualParams },
};

/**
 * Длинные имя и описание: оба обрезаются на 2-й строке многоточием (§12.3).
 */
export const LongText: Story = {
  name: 'Длинный текст',
  args: {
    children: rows([
      {
        name: 'Очень длинное название поставщика, которое не помещается даже в две строки текста',
        description:
          'Прямой поставщик ТК Садовод КОРПУС Б 2А-34, доставка по всей России и странам СНГ',
        avatarSrc: fixture('supplier-avatar-square'),
      },
    ]),
  },
  parameters: { visual: { place: { x: 10, y: 20, width: 370 } } satisfies VisualParams },
};

/**
 * [уточнить] Загрузка (§12.7): скриншота нет — SupplierRowSkeleton на боксах строки (аватар,
 * две строки имени, круг сердца), высота строки та же (96).
 */
export const Loading: Story = {
  name: 'Загрузка',
  args: {
    'aria-busy': true,
    children: [0, 1, 2].map((key) => <SupplierRowSkeleton key={key} />),
  },
  parameters: { visual: { place: { x: 10, y: 20, width: 370 } } satisfies VisualParams },
};

/** Нажатие строки (§12.7): `pressable` на области аватара и имени — scale(.97) + brightness(.96). */
export const Pressed: Story = {
  name: 'Нажата строка',
  render: () => (
    <SupplierList>
      <SupplierRow
        name="VIBESHOP"
        avatarSrc={fixture('supplier-avatar-9316-1')}
        favorite={false}
        favoriteLabel="В избранное"
        className="[&>button:first-child]:scale-97 [&>button:first-child]:brightness-96"
      />
    </SupplierList>
  ),
  parameters: { visual: { place: { x: 10, y: 20, width: 370 } } satisfies VisualParams },
};
