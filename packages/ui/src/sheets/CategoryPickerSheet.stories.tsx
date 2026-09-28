// Истории CategoryPickerSheet (§12.7): шторка «Категории» [9315] — со сверкой; мультивыбор —
// интерактивная история без тега. Вид выбранного чипа — [ждём скрин]. Кнопок «Сбросить» и
// «Применить» на 9315 нет (решение заказчика 28.09.2026, скриншота нет): полоса с ними — внизу
// шторки, там, где у эталона нав-бар, и в область сверки не попадает.
//
// Остаток: ручка и заголовок у нас на 0,33 выше (от верха шторки у эталонов ручка на 18,67 /
// 19 / 19,33 — 9303 / 9320 / 9315, у нас 19); верхняя кайма чипов 1-го ряда на пороге границ;
// сквозь чипы эталона тоже просвечивает список (маски), а ChipButton непрозрачный.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { FIRST_NAME_THROUGH_SHEET_9315, SheetUnderlay9315 } from '../_fixtures/suppliers-9315.tsx';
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
    resetLabel: 'Сбросить',
    onReset: () => {},
    resetDisabled: true,
    applyLabel: 'Применить',
    onApply: () => {},
  },
} satisfies Meta<typeof CategoryPickerSheet>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Строки списка поставщиков 9314: на 9315 под шторкой тот же список, строка в строку. */
const ROWS_9314 = List9314.args?.children;

/**
 * Окружение 9315 (src/_fixtures/suppliers-9315.tsx): под шторкой список не затемнён, у компонента
 * подложка лежит и под шторкой (единое поведение 9303/9320). История рисует это окружение, не
 * трогая шторку:
 * - экран «Поставщиков» в кадре — список 9314 под подложкой (над шторкой он затемнён, как на
 *   эталоне; заодно харнесс дожидается картинок аватаров);
 * - копию списка между подложкой и шторкой (SheetUnderlay9315): под шторкой он не затемнён.
 */
function Suppliers9315Underlay() {
  return (
    <>
      <SupplierList className="absolute top-[200.67px] left-10 w-370">{ROWS_9314}</SupplierList>
      <SheetUnderlay9315>{ROWS_9314}</SheetUnderlay9315>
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
        FIRST_NAME_THROUGH_SHEET_9315,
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

/**
 * Мультивыбор: чип — переключатель (aria-pressed); вид выбранного — [ждём скрин]. «Сбросить»
 * снимает выбор в шторке, «Применить» передаёт его наружу (здесь — в заголовок истории).
 */
export const Interactive: Story = {
  name: 'Мультивыбор',
  render: (args) => {
    const [selected, setSelected] = useState<string[]>(['2', '4']);
    const [applied, setApplied] = useState<string[]>([]);
    return (
      <CategoryPickerSheet
        {...args}
        title={`Категории (применено: ${applied.length})`}
        selectedIds={selected}
        onChange={setSelected}
        resetDisabled={selected.length === 0}
        onReset={() => setSelected([])}
        onApply={() => setApplied(selected)}
      />
    );
  },
};
