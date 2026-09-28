// Истории Checkbox (§12.7 PaywallSheet: согласия). Скриншота нет — истории без тега `visual`.
// Строка — с полями шторки 19–371 (как строки 9320). Тексты — плейсхолдеры [уточнить].
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { Checkbox } from './Checkbox.tsx';

const PLACE = { place: { x: 19, y: 400, width: 352 } } satisfies VisualParams;

const meta = {
  title: 'Controls/Checkbox',
  component: Checkbox,
  args: {
    children: (
      <>
        Принимаю{' '}
        <a href="https://example.com/offer" className="text-accent-text underline">
          условия оферты и автоплатежа
        </a>
      </>
    ),
  },
  parameters: { visual: PLACE, frame: { background: 'var(--gradient-sheet)' } },
} satisfies Meta<typeof Checkbox>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Выключен (по умолчанию — без предзаполненной галочки, §8.3 п.1). */
export const Off: Story = { name: 'Выключен' };

/** Включён: заливка `radio-on`, белая галочка. */
export const On: Story = { name: 'Включён', args: { defaultChecked: true } };

/** Подпись в две строки: квадрат — по первой строке. */
export const TwoLines: Story = {
  name: 'Две строки',
  args: {
    children: (
      <>
        Даю согласие на{' '}
        <a href="https://example.com/privacy" className="text-accent-text underline">
          обработку персональных данных
        </a>{' '}
        в соответствии с политикой [уточнить текст]
      </>
    ),
  },
};

/** [уточнить] Ошибка (форма пометила поле): рамка `favorite`. */
export const Invalid: Story = { name: 'Ошибка', args: { 'aria-invalid': true } };

/** [уточнить] Недоступен (§12.7). */
export const Disabled: Story = {
  name: 'Недоступен',
  args: { disabled: true, defaultChecked: true },
};
