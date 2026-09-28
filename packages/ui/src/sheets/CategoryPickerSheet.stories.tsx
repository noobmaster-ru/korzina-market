// Истории CategoryPickerSheet (§12.7): шторка «Категории» [9315] — со сверкой; мультивыбор —
// интерактивная история без тега. Выбранный чип и кнопки «Применить / Сбросить» — [ждём скрин].
//
// Остаток: ручка и заголовок у нас на 0,33 выше (от верха шторки у эталонов ручка на 18,67 /
// 19 / 19,33 — 9303 / 9320 / 9315, у нас 19); верхняя кайма чипов 1-го ряда на пороге границ;
// сквозь чипы эталона тоже просвечивает список (маски), а ChipButton непрозрачный.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { List9314 } from '../cards/SupplierList.stories.tsx';
import { SupplierList } from '../cards/SupplierList.tsx';
import { type CategoryOption, CategoryPickerSheet } from './CategoryPickerSheet.tsx';

/** Категории — плитки каталога без «Поставщиков» и «Акций» (TEXTS.md «Плитки»), порядок 9315. */
const CATEGORIES: CategoryOption[] = [
  'Новый Год',
  'Женщинам',
  'Мужчинам',
  'Одежда для детей',
  'Обувь',
  'Сумки',
  'Головные уборы',
  'Текстиль',
  'Аксессуары',
  'Игрушки',
  'Товары для дома',
  'Косметика и парфюмерия',
  'Канцтовары',
].map((label, index) => ({ id: String(index + 1), label }));

const meta = {
  title: 'Sheets/CategoryPickerSheet',
  component: CategoryPickerSheet,
  args: {
    defaultOpen: true,
    title: 'Категории',
    subtitle: 'Можно выбрать несколько',
    categories: CATEGORIES,
    selectedIds: [],
    onChange: () => {},
  },
} satisfies Meta<typeof CategoryPickerSheet>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Строки списка поставщиков 9314: на 9315 под шторкой тот же список, строка в строку. */
const ROWS_9314 = List9314.args?.children;

/**
 * Окружение 9315 (слои §5.1 [уточнить], PLAN §19 п.39). На 9315 подложка затемняет экран только
 * над шторкой, а под шторкой список поставщиков не затемнён: сквозь полупрозрачную шторку (см.
 * BottomSheet) он читается — перепад 7–8 уровней, текст строк в зазорах сетки, аватары и сердца.
 * У компонента подложка лежит и под шторкой (единое поведение 9303/9320). Чтобы сверить сам
 * компонент в окружении 9315, история рисует это окружение, не трогая шторку:
 * - экран «Поставщиков» в кадре — список 9314 под подложкой (над шторкой он затемнён, как на
 *   эталоне; заодно харнесс дожидается картинок аватаров);
 * - копию списка — порталом в body между подложкой (`z-backdrop` 50) и шторкой (`z-sheet` 60),
 *   обрезанную по контуру шторки (верх 201,33 — предел 72dvh, r-32): под шторкой он не затемнён.
 */
function Suppliers9315Underlay() {
  return (
    <>
      <SupplierList className="absolute top-[200.67px] left-10 w-370">{ROWS_9314}</SupplierList>
      {createPortal(
        <div
          aria-hidden
          className="pointer-events-none fixed inset-x-0 top-[201.33px] bottom-0 z-[55] overflow-hidden rounded-t-32 bg-page"
        >
          <SupplierList className="absolute top-[-0.66px] left-10 w-370">{ROWS_9314}</SupplierList>
        </div>,
        document.body,
      )}
    </>
  );
}

/**
 * Категории [9315]: верх 201,33 (предел высоты 72 % вьюпорта), ручка 220,67–225,67, cap
 * заголовка 249,67, подзаголовок 290–299,67, чипы с 319,67 (ряды 58 / 60 / 58 / 58, зазор 9).
 * Под шторкой — окружение 9315 (Suppliers9315Underlay): сквозь шторку просвечивает список.
 *
 * Область — шторка с 195,33 до 626: ниже 628,67 на эталоне поверх шторки лежит нав-бар (у нас
 * шторка выше нав-бара — единое поведение 9303/9320, §5.1 [уточнить]), маска — на его тени.
 * Над шторкой — подложка на экране «Поставщиков»: на эталоне она без blur, у нас с blur (маска).
 * Текст списка сквозь шторку — перепад 6–10 уровней, на пороге границ: где он проходит порог у
 * эталона и у нас, точки совпадают; 1-я строка имени у эталона ниже порога, у нас выше — маска.
 */
export const Default9315: Story = {
  name: 'Категории (9315)',
  tags: ['visual'],
  render: (args) => (
    <>
      <Suppliers9315Underlay />
      <CategoryPickerSheet {...args} />
    </>
  ),
  parameters: {
    visual: {
      ref: '9315',
      region: { x: 0, y: 195.33, width: 390, height: 626 - 195.33 },
      masks: [
        {
          x: 0,
          y: 195.33,
          width: 390,
          height: 3,
          reason:
            'Подложка над шторкой: на эталоне без blur, у нас с blur (единое поведение 9303/9320, §5.1)',
        },
        {
          x: 106,
          y: 220,
          width: 178,
          height: 17,
          reason:
            'Текст списка сквозь шторку — 1-я строка имени «К Б 2А-34 Женская» (222,33–234,33): ' +
            'перепад на эталоне 6–7 уровней, у нас 8 — на пороге Собеля (30), граница есть только ' +
            'в кадре (2-я строка «одежда ISMAT» с перепадом 7–8 совпадает). Под маской — и ручка ' +
            '(220,67–225,67): она сверяется на 9303 и 9320',
        },
        {
          x: 0,
          y: 622,
          width: 390,
          height: 4,
          reason:
            'Тень нав-бара (верх 628,67) над шторкой на эталоне; у нас шторка поверх нав-бара ' +
            '(единое поведение 9303/9320, §5.1)',
        },
      ],
    } satisfies VisualParams,
  },
};

/** Мультивыбор: чип — переключатель (aria-pressed); вид выбранного — [ждём скрин]. */
export const Interactive: Story = {
  name: 'Мультивыбор',
  render: (args) => {
    const [selected, setSelected] = useState<string[]>(['2', '4']);
    return <CategoryPickerSheet {...args} selectedIds={selected} onChange={setSelected} />;
  },
};
