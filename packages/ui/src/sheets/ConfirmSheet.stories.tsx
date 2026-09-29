// Истории ConfirmSheet (§12.7): подтверждение «Отменить подписку» [9305]. Скриншота шторки у
// конкурента нет — истории без тега `visual`. Тексты — заглушки приложения (TEXTS.md).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ConfirmSheet } from './ConfirmSheet.tsx';

const meta = {
  title: 'Sheets/ConfirmSheet',
  component: ConfirmSheet,
  args: {
    defaultOpen: true,
    title: 'Отключить автопродление?',
    description:
      'Следующего списания не будет, доступ сохранится до 26 октября 2026. Включить автопродление снова можно только новой оплатой.',
    confirmLabel: 'Отключить',
    cancelLabel: 'Оставить',
    onConfirm: () => {},
    onCancel: () => {},
  },
} satisfies Meta<typeof ConfirmSheet>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { name: 'Отключить автопродление' };

/** Запрос отправлен: кнопки недоступны. */
export const Pending: Story = { name: 'Отправка', args: { pending: true } };
