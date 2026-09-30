// Истории ConfirmSheet (§12.7): «⚠️ Уверены, что хотите уйти?» перед отменой подписки [9441] —
// со сверкой; отправка — без тега (скриншота нет). Тексты — как на эталоне (TEXTS.md «Настройки»).
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { ConfirmSheet } from './ConfirmSheet.tsx';

const meta = {
  title: 'Sheets/ConfirmSheet',
  component: ConfirmSheet,
  args: {
    defaultOpen: true,
    title: '⚠️ Уверены, что хотите уйти?',
    description:
      'Отменяя подписку, вы возвращаетесь к рознице и снова начинаете переплачивать в 5–10 раз за те же самые товары, которые сейчас доступны вам по закупочным ценам поставщиков.',
    keepLabel: '👉 ОСТАВИТЬ ДОСТУП',
    confirmLabel: 'Всё равно отменить',
    onKeep: () => {},
    onConfirm: () => {},
  },
} satisfies Meta<typeof ConfirmSheet>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * 9441: верх шторки 305,33, ручка 324,33–329,33, cap заголовка 354,67 (две строки, базовые
 * линии 373,33 / 402,33), абзац 426,67–525,33, зелёная 551,33–603,33, серая 611,33–655,33.
 * Область — шторка с 300 до 662: ниже углы экрана устройства и индикатор Home. Над шторкой —
 * подложка над размытым экраном (маска: экрана в истории нет).
 *
 * Остаток: эмодзи 👉 Chrome рисует мельче, чем WebKit (жёлтая часть 13,67 против 17), — группа
 * «эмодзи + текст» по центру уже на 5, и «ОСТАВИТЬ ДОСТУП» левее эталона на 2,67. Разница
 * платформы, не вёрстки: на iPhone эмодзи тот же, что у конкурента.
 */
export const Leave9441: Story = {
  name: 'Уверены, что хотите уйти? (9441)',
  tags: ['visual'],
  parameters: {
    visual: {
      ref: '9441',
      region: { x: 0, y: 300, width: 390, height: 662 - 300 },
      masks: [
        {
          x: 0,
          y: 300,
          width: 390,
          height: 4,
          reason:
            'Подложка над шторкой: на эталоне под ней размытый экран «Настроек», в истории — фон кадра',
        },
      ],
    } satisfies VisualParams,
  },
};

/** Запрос отправлен: кнопки недоступны. */
export const Pending: Story = { name: 'Отправка', args: { pending: true } };
