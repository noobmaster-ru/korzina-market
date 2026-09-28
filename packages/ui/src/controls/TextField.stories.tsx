// Истории TextField (§12.7 PaywallSheet: «форма email… (SearchField-стиль)»). Скриншота нет —
// истории без тега `visual`. Поле стоит там же, где SearchField default на 9297 (16–374 × 16),
// чтобы вид можно было сравнить с ним глазами. Тексты — плейсхолдеры [уточнить].
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { TextField } from './TextField.tsx';

const PLACE = { place: { x: 16, y: 16, width: 358 } } satisfies VisualParams;

const meta = {
  title: 'Controls/TextField',
  component: TextField,
  args: { label: 'Email для чека', placeholder: 'Email для чека' },
  parameters: { visual: PLACE },
} satisfies Meta<typeof TextField>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Пустое поле с плейсхолдером `text-placeholder`. */
export const Empty: Story = { name: 'Пустое' };

/** Введённый email — `text-primary`. */
export const Filled: Story = { name: 'Заполнено', args: { defaultValue: 'ivan@example.com' } };

/** [уточнить] Ошибка: рамка и текст `favorite`, aria-invalid + aria-describedby. */
export const WithError: Story = {
  name: 'Ошибка',
  args: { defaultValue: 'ivan@', error: 'Проверьте email [уточнить текст]' },
};

/** [уточнить] Недоступно (§12.7): текст `icon-muted`. */
export const Disabled: Story = {
  name: 'Недоступно',
  args: { defaultValue: 'ivan@example.com', disabled: true },
};
