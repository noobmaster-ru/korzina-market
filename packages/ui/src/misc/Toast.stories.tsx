// Истории Toast (§12.7): уведомление над нав-баром — скриншота нет, без тега visual. Тексты —
// заглушки приложения (TEXTS.md, «Заглушки до текстов заказчика»).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Toast } from './Toast.tsx';

const meta = {
  title: 'Misc/Toast',
  component: Toast,
  args: {
    open: true,
    children: 'Не удалось сохранить валюту. Попробуйте ещё раз.',
    duration: 0,
  },
} satisfies Meta<typeof Toast>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Валюта не сохранилась («Профиль»). [уточнить] Скриншота нет. */
export const Default: Story = { name: 'Сбой сохранения' };

/** Короткий текст — исход нажатия в шторке оплаты. */
export const Short: Story = { name: 'Короткий', args: { children: 'Подписка уже оформлена' } };
