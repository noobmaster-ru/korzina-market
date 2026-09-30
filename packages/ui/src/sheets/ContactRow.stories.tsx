// Истории ContactRow и SupplierContactsSheet (§12.7): шторка «Контакты поставщика» [9303] и с двумя
// контактами [9468] — со сверкой; строка отдельно (на фоне шторки); нажатие — без тега.
//
// Остаток (p95 0,75–0,94): шторка от низа вьюпорта 719 стоит на 0,33 ниже эталона (кадр 718,67),
// текст в пределах 0,33–0,67; верхний край строки (белая рамка на светлой шторке) у эталона
// местами ниже порога; max ≈43 px — одиночные точки размытого экрана сквозь шторку у её низа.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { ContactRow, SupplierContactsSheet } from './ContactRow.tsx';

const meta = {
  title: 'Sheets/ContactRow',
  component: ContactRow,
  args: {
    contactType: 'telegram',
    label: 'telegram',
    value: 'https://t.me/saladin113',
  },
  // Фон строки на эталоне — шторка (у строки #EBEDEF … #E9ECEF). `gradient-sheet` полупрозрачный
  // (α 0,97…0,95): под ним — затемнённый подложкой экран, в стенде ≈#8B909C (BottomSheet).
  parameters: { frame: { background: 'var(--gradient-sheet), #8B909C' } },
} satisfies Meta<typeof ContactRow>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Контакты поставщика [9303]: шторка с 444,33, ручка 463–468, cap заголовка 491,67, cap
 * подзаголовка 528,67, строка 19–371 × 560–632, низ — 86,67 до края. Шторка стоит от низа
 * вьюпорта 719 (кадр — 718,67), поэтому у нас она ниже эталона на 0,33.
 *
 * Область — шторка с 438,33 до 662: ниже — углы экрана устройства (чёрные с y ≈668) и
 * индикатор Home. Над шторкой — маска: на эталоне подложка лежит на размытом экране товара,
 * в истории экрана нет.
 */
export const Sheet9303: Story = {
  name: 'Шторка контактов (9303)',
  tags: ['visual'],
  render: () => (
    <SupplierContactsSheet
      defaultOpen
      title="Контакты поставщика"
      supplierName="Женская и мужская одежда"
      contacts={[{ type: 'telegram', label: 'telegram', value: 'https://t.me/saladin113' }]}
    />
  ),
  parameters: {
    visual: {
      ref: '9303',
      region: { x: 0, y: 438.33, width: 390, height: 662 - 438.33 },
      masks: [
        {
          x: 0,
          y: 438.33,
          width: 390,
          height: 3,
          reason:
            'Подложка над шторкой: на эталоне под ней размытый экран товара, в истории — фон кадра',
        },
      ],
    } satisfies VisualParams,
  },
};

/** Строка контакта [9303] отдельно: 19–371 × 560–632 на фоне шторки. Область — строка ± 6. */
export const Row9303: Story = {
  name: 'Строка telegram (9303)',
  tags: ['visual'],
  parameters: {
    visual: {
      ref: '9303',
      place: { x: 19, y: 560, width: 352 },
      region: { x: 13, y: 554, width: 364, height: 84 },
    } satisfies VisualParams,
  },
};

/** Длинный URL обрезается многоточием (§12.3: `contact-value` 1 строка + …). */
export const LongValue: Story = {
  name: 'Длинный URL',
  args: { value: 'https://t.me/very_long_supplier_username_for_orders_and_questions' },
  parameters: { visual: { place: { x: 19, y: 560, width: 352 } } satisfies VisualParams },
};

/** Нажатие (§12.7): `pressable` — scale(.97) + brightness(.96). */
export const Pressed: Story = {
  name: 'Нажата',
  args: { className: 'scale-97 brightness-96' },
  parameters: { visual: { place: { x: 19, y: 560, width: 352 } } satisfies VisualParams },
};

/**
 * [уточнить] Недоступна (§12.7 disabled): на скриншотах нет — тип и значение `icon-muted`,
 * нажатие не срабатывает.
 */
export const Disabled: Story = {
  name: 'Недоступна',
  args: { disabled: true },
  parameters: { visual: { place: { x: 19, y: 560, width: 352 } } satisfies VisualParams },
};

/**
 * Несколько контактов [9468]: «telegram» и «max», у обоих — облачко; значение — адрес как у
 * поставщика, длинный обрезается многоточием. Строки 478–550 и 560–632 — зазор 10, низ тот
 * же, что с одним контактом: шторка на 82 выше (с 362,33). Область и маска — как у 9303.
 */
export const Several9468: Story = {
  name: 'Несколько контактов (9468)',
  tags: ['visual'],
  render: () => (
    <SupplierContactsSheet
      defaultOpen
      title="Контакты поставщика"
      supplierName="Somoniyon| Женская одежда"
      contacts={[
        { type: 'telegram', label: 'telegram', value: 'https://t.me/+79775965599' },
        { type: 'max', label: 'max', value: 'https://max.ru/u/f9LHodD0cOJ4sQk2mX8tVbN7wZrAe' },
      ]}
    />
  ),
  parameters: {
    visual: {
      ref: '9468',
      region: { x: 0, y: 356.33, width: 390, height: 662 - 356.33 },
      masks: [
        {
          x: 0,
          y: 356.33,
          width: 390,
          height: 3,
          reason:
            'Подложка над шторкой: на эталоне под ней размытый экран поставщика, в истории — фон кадра',
        },
      ],
    } satisfies VisualParams,
  },
};
