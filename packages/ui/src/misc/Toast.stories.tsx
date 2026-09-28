// Истории Toast (§12.7): уведомление над нав-баром — скриншота нет, без тега visual. Текст —
// заглушка приложения (TEXTS.md «Поставщики»: фильтр закрыли, не нажав «Применить»).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Toast } from './Toast.tsx';

const meta = {
  title: 'Misc/Toast',
  component: Toast,
  args: {
    open: true,
    children: 'Фильтр не применён',
    action: { label: 'Применить', onClick: () => {} },
    duration: 0,
  },
} satisfies Meta<typeof Toast>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Фильтр поставщиков закрыли без «Применить»: текст и кнопка. [уточнить] Скриншота нет. */
export const Default: Story = { name: 'С кнопкой' };

/** Без кнопки — только текст. */
export const TextOnly: Story = { name: 'Только текст', args: { action: undefined } };

/** Длинный текст переносится, кнопка остаётся справа. */
export const LongText: Story = {
  name: 'Длинный текст',
  args: { children: 'Фильтр не применён: выбранные категории не показаны в списке' },
};
