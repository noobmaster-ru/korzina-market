// Истории экрана «Поставщики» (этапы 3.5, 6.3): список [9314], он же прокручен [9316], шторка
// «Категории» поверх [9315], фильтр по трём категориям [9446] и шторка с выбором [9445] — шаблон
// в ScreenStory (+ BottomNav, таб каталога), сверка всего кадра. Тексты — TEXTS.md «Поставщики»,
// подпись кнопки — «Назад». Строки и аватары — ./story-data.tsx (фикстуры эталонов, как в историях SupplierList). В приложении список
// виртуализирован (§5.1) — здесь строки обычные: виртуализация не меняет раскладку.
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  FIRST_NAME_THROUGH_SHEET_9315,
  SheetUnderlay9315,
  SheetUnderlay9445,
} from '../../_fixtures/suppliers-9315.tsx';
import { SupplierRow, SupplierRowSkeleton } from '../../cards/SupplierList.tsx';
import { CategoryPickerSheet } from '../../sheets/CategoryPickerSheet.tsx';
import { ScreenStory } from '../_layout/ScreenStory.tsx';
import { screenVisual } from '../_layout/screen-visual.ts';
import { SuppliersScreen } from './SuppliersScreen.tsx';
import {
  CATEGORIES_9315,
  FILTER_9446,
  SELECTED_9446,
  SUPPLIERS_9314,
  SUPPLIERS_9316,
  SUPPLIERS_9446,
  SUPPLIERS_TEXTS,
  type SupplierData,
} from './story-data.tsx';

const meta = {
  title: 'Screens/Suppliers',
  component: SuppliersScreen,
  args: {
    title: SUPPLIERS_TEXTS.title,
    backLabel: SUPPLIERS_TEXTS.back,
    filter: SUPPLIERS_TEXTS.filter,
  },
} satisfies Meta<typeof SuppliersScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

function rows(list: readonly (SupplierData & { favorite?: boolean })[]) {
  return list.map(({ id, favorite = false, ...row }) => (
    <SupplierRow
      key={id}
      {...row}
      favorite={favorite}
      favoriteLabel={SUPPLIERS_TEXTS.favoriteLabel}
    />
  ));
}

/** Аватар строки: 70,33 с рамкой на x 25 (§12.5) ± 2 по ширине, по высоте — от `y0` до `y1`. */
const avatarMask = (y0: number, y1: number, reason: string) => ({
  x: 23,
  y: y0,
  width: 74.33,
  height: y1 - y0,
  reason,
});

/** Верх нав-бара на эталонах (§12.5 BottomNav: 372×74, bottom 16) и его низ. */
const NAV_TOP = 628.67;
const NAV_BOTTOM = 702.67;
const FRAME_BOTTOM = 718.67;

/**
 * Поставщики [9314]: шапка, карточка фильтра 72,67–188,67, список с 200,67 (строка 1 — 98,
 * дальше по 96). Над нав-баром видно 20 px аватара 5-й строки, под баром — верх аватара 6-й:
 * фикстур нет, маски. Имя 5-й строки под баром (α 0,975) границ не даёт, как и у эталона.
 *
 * Остатки (review.png и edges просмотрены) — как у компонентных историй: эмодзи
 * «2️⃣🅰️-3️⃣4️⃣» Chrome и iOS рисуют по-разному (SupplierList), верхний край карточки фильтра
 * местами ниже порога у эталона (FilterCard).
 */
export const List9314: Story = {
  name: 'Поставщики (9314)',
  tags: ['visual'],
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <SuppliersScreen {...args}>{rows(SUPPLIERS_9314)}</SuppliersScreen>
    </ScreenStory>
  ),
  parameters: {
    visual: screenVisual('9314', {
      masks: [
        // Рамка аватара 5-й строки — с 608,17 (строка с 595,33, аватар по центру 96).
        avatarMask(
          606.17,
          NAV_TOP,
          'Аватар 5-й строки (MELADO) над нав-баром: фикстуры нет — у нас плейсхолдер',
        ),
        // 6-я строка с 691,33 — рамка аватара с 704,17.
        avatarMask(
          702.17,
          FRAME_BOTTOM,
          'Аватар 6-й строки под нав-баром: поставщика нет на других скриншотах, фикстуры нет',
        ),
      ],
    }),
  },
};

/**
 * Список сразу после строк 9314: 9316 с другими поставщиками на кадре. Сколько строк между ними
 * у конкурента, не понять (refs.manifest: scrollY ≈ 21 + 96·k), — в истории строки 9316 идут
 * сразу за строками 1–5 9314.
 */
const LIST_9316 = [...SUPPLIERS_9314.slice(0, 5), ...SUPPLIERS_9316];

/**
 * Прокрутка 9316: 1-я строка VIBESHOP — с −2,33 (центр 45,67, как в SupplierList List9316).
 * Строки списка — с 209,33 (список с 200,67, рамка 1 и поле 7,67), перед VIBESHOP — пять строк
 * 9314 (98 + 4 × 96): 209,33 + 482 + 2,33.
 */
const SCROLL_9316 = 693.67;

/**
 * Прокручено [9316]: шапка и фильтр ушли вверх, строки по 96; 7-я — без аватара (плейсхолдер
 * `store`, как у эталона), 8-я «1000 мелочей» — под нав-баром, видна полосой ниже него: её
 * аватара нет в фикстурах — маска.
 *
 * Остатки — как у SupplierList List9316: эмодзи «🎀», тени сердец у края.
 */
export const Scrolled9316: Story = {
  name: 'Поставщики, прокручено (9316)',
  tags: ['visual'],
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <SuppliersScreen {...args}>{rows(LIST_9316)}</SuppliersScreen>
    </ScreenStory>
  ),
  parameters: {
    visual: screenVisual('9316', {
      scrollY: SCROLL_9316,
      masks: [
        // 8-я строка с 669,67 — аватар 682,5–752,83; над низом бара его закрывает бар (α 0,975).
        avatarMask(
          NAV_BOTTOM,
          FRAME_BOTTOM,
          'Аватар 8-й строки («1000 мелочей») под нав-баром: фикстуры нет',
        ),
      ],
    }),
  },
};

/**
 * Шторка «Категории» поверх списка [9315]. Слои — единое поведение 9303/9320 (§5.1, §19 п. 39):
 * у нас подложка размыта и лежит под всей шторкой, шторка — поверх нав-бара. У конкурента на 9315
 * подложка без blur, список под шторкой не затемнён и читается сквозь неё, а нав-бар лежит поверх
 * шторки. Поэтому:
 * - под шторкой история рисует окружение 9315 — незатемнённую копию списка (SheetUnderlay9315,
 *   как в CategoryPickerSheet Default9315): без неё строки сквозь шторку есть только у эталона;
 * - экран над шторкой (размыт только у нас) и полоса нав-бара закрыты масками, как и 1-я строка
 *   имени сквозь шторку (на пороге границ).
 *
 * Остаток — как у Default9315: ручка и заголовок на 0,33 выше, верхняя кайма чипов 1-го ряда на
 * пороге границ.
 */
export const Filter9315: Story = {
  name: 'Шторка «Категории» (9315)',
  tags: ['visual'],
  render: (args) => (
    <ScreenStory
      nav={{ active: 'catalog', favoritesCount: 0 }}
      sheet={
        <CategoryPickerSheet
          open
          title={SUPPLIERS_TEXTS.sheetTitle}
          subtitle={SUPPLIERS_TEXTS.sheetSubtitle}
          categories={CATEGORIES_9315}
          selectedIds={[]}
          onChange={() => {}}
          resetLabel={SUPPLIERS_TEXTS.reset}
          onReset={() => {}}
        />
      }
    >
      <SuppliersScreen {...args}>{rows(SUPPLIERS_9314)}</SuppliersScreen>
      <SheetUnderlay9315>{rows(SUPPLIERS_9314)}</SheetUnderlay9315>
    </ScreenStory>
  ),
  parameters: {
    visual: screenVisual('9315', {
      masks: [
        FIRST_NAME_THROUGH_SHEET_9315,
        {
          x: 0,
          y: 0,
          width: 390,
          height: 198.33,
          reason:
            'Экран над шторкой под подложкой: у конкурента без blur, у нас с blur (единое ' +
            'поведение 9303/9320, §5.1, §19 п. 39)',
        },
        {
          x: 0,
          y: 622,
          width: 390,
          height: FRAME_BOTTOM - 622,
          reason:
            'Нав-бар (с 628,67) и его тень: у конкурента поверх шторки, у нас шторка поверх ' +
            'нав-бара (§5.1, §19 п. 39)',
        },
      ],
    }),
  },
};

/** Загрузка первой страницы (§12.7 loading): скелетоны строк. [уточнить] Скриншота нет. */
export const Loading: Story = {
  name: 'Загрузка',
  args: { busy: true },
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <SuppliersScreen {...args}>
        {[1, 2, 3, 4, 5].map((key) => (
          <SupplierRowSkeleton key={key} />
        ))}
      </SuppliersScreen>
    </ScreenStory>
  ),
};

/**
 * Фильтр по трём категориям [9446]: карточка 72,67–272 с чипами «Новый Год», «Одежда для
 * детей», «Обувь» и «Сбросить», список с 284,67 (ISMAT в избранном). Эталон снят в отскоке
 * прокрутки у верха: весь экран на 1,33 ниже 9314 (шапка 16,67, карточка 74) — прокрутить вверх
 * за край стенд не может, сдвиг в допуске.
 */
export const Filtered9446: Story = {
  name: 'Фильтр по трём категориям (9446)',
  tags: ['visual'],
  args: { filter: FILTER_9446 },
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 4 }}>
      <SuppliersScreen {...args}>{rows(SUPPLIERS_9446)}</SuppliersScreen>
    </ScreenStory>
  ),
  parameters: {
    visual: screenVisual('9446', {
      masks: [
        // 4-я строка с 594,67 (список 286 + 98 + 2 × 96 + 1,33) — рамка аватара с 598,67.
        avatarMask(
          596.67,
          NAV_TOP,
          'Аватар 4-й строки («Нижнее бельё для всей семьи») над нав-баром: фикстуры нет — у нас плейсхолдер',
        ),
        avatarMask(
          NAV_BOTTOM,
          FRAME_BOTTOM,
          'Аватар 5-й строки под нав-баром: поставщика нет на других скриншотах, фикстуры нет',
        ),
      ],
    }),
  },
};

/**
 * Шторка с выбором поверх экрана с фильтром [9445]: выбор применяется сразу — карточка под
 * шторкой уже «3 выбрано» (решение заказчика 30.09.2026). Содержимое шторки прокручено на 40,33
 * (ручка ушла за верх): cap заголовка 209,33 против 249,67 на 9315. Слои — как у Filter9315:
 * под шторкой — незатемнённая копия экрана (SheetUnderlay9445), экран над шторкой и нав-бар —
 * под масками.
 */
export const Filter9445: Story = {
  name: 'Шторка «Категории», выбрано 3 (9445)',
  tags: ['visual'],
  args: { filter: FILTER_9446 },
  render: (args) => (
    <ScreenStory
      nav={{ active: 'catalog', favoritesCount: 4 }}
      sheet={
        <CategoryPickerSheet
          open
          data-visual-scroll
          title={SUPPLIERS_TEXTS.sheetTitle}
          subtitle={SUPPLIERS_TEXTS.selected}
          categories={CATEGORIES_9315}
          selectedIds={SELECTED_9446}
          onChange={() => {}}
          resetLabel={SUPPLIERS_TEXTS.reset}
          onReset={() => {}}
        />
      }
    >
      <SuppliersScreen {...args}>{rows(SUPPLIERS_9446)}</SuppliersScreen>
      <SheetUnderlay9445 />
    </ScreenStory>
  ),
  parameters: {
    visual: screenVisual('9445', {
      masks: [
        {
          x: 0,
          y: 0,
          width: 390,
          height: 198.33,
          reason:
            'Экран над шторкой под подложкой: у конкурента без blur, у нас с blur (единое ' +
            'поведение 9303/9320, §5.1, §19 п. 39)',
        },
        {
          x: 0,
          y: 622,
          width: 390,
          height: FRAME_BOTTOM - 622,
          reason:
            'Нав-бар (с 628,67) и его тень: у конкурента поверх шторки, у нас шторка поверх ' +
            'нав-бара (§5.1, §19 п. 39)',
        },
      ],
    }),
  },
};

/** Поставщиков нет (наша заглушка, TEXTS.md) — на высоте пустого «Избранного» [9295]. */
export const Empty: Story = {
  name: 'Пусто',
  args: { stateText: 'В выбранных категориях пока нет поставщиков.' },
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <SuppliersScreen {...args} />
    </ScreenStory>
  ),
};

/**
 * Без доступа (решение 5): вместо карточки фильтра и списка — SubscribeCard [9326] с кнопкой
 * оплаты. [уточнить] Скриншота нет, тексты — заглушки приложения (TEXTS.md).
 */
export const Locked: Story = {
  name: 'Без доступа',
  args: { locked: SUPPLIERS_TEXTS.locked },
  render: (args) => (
    <ScreenStory nav={{ active: 'catalog', favoritesCount: 0 }}>
      <SuppliersScreen {...args} />
    </ScreenStory>
  ),
};
