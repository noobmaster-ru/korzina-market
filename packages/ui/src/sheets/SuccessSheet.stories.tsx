// Истории SuccessSheet (§12.7): «Автопродление отключено» после отмены подписки [9443] — со
// сверкой. Тексты и бренд — как на эталоне (в приложении — «Корзина», TEXTS.md «Настройки»).
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { REF_BRAND } from '../_fixtures/reference.ts';
import { SuccessSheet } from './SuccessSheet.tsx';

const meta = {
  title: 'Sheets/SuccessSheet',
  component: SuccessSheet,
  args: {
    defaultOpen: true,
    title: 'Автопродление отключено',
    description: `Доступ к ${REF_BRAND} сохранится до 26 октября 2026. Новых списаний не будет.`,
    doneLabel: 'Готово',
    onDone: () => {},
  },
} satisfies Meta<typeof SuccessSheet>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * 9443: верх шторки 353,33, ручка 372,33–377,33, круг 397,33–459,33, cap заголовка 480,67 (две
 * строки, базовые линии 499,33 / 528,33), абзац 548,33–578,33, «Готово» 603,33–655,33. Область —
 * шторка с 348 до 662, над ней — подложка (маска: экрана в истории нет).
 */
export const Done9443: Story = {
  name: 'Автопродление отключено (9443)',
  tags: ['visual'],
  parameters: {
    visual: {
      ref: '9443',
      region: { x: 0, y: 348, width: 390, height: 662 - 348 },
      masks: [
        {
          x: 0,
          y: 348,
          width: 390,
          height: 4,
          reason:
            'Подложка над шторкой: на эталоне под ней размытый экран «Настроек», в истории — фон кадра',
        },
      ],
    } satisfies VisualParams,
  },
};
