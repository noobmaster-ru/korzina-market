// Истории SecondaryButton (§12.7): «Отменить подписку» [9305] — со сверкой; нажатие и disabled —
// без тега `visual`. Фон кадра — SubscriptionCard в своих координатах.
// Остаток (p95 0,47): глифы текста в пределах 1 device px; max ≈4 px — 4–8 одиночных точек
// внутри букв (сглаживание штрихов 12,55/800 у Chrome и iOS разное).
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FrameParams, VisualParams } from '../../visual/harness/shared.ts';
import { SecondaryButton } from './SecondaryButton.tsx';

const meta = {
  title: 'Controls/SecondaryButton',
  component: SecondaryButton,
  args: { children: 'Отменить подписку' },
} satisfies Meta<typeof SecondaryButton>;

export default meta;
type Story = StoryObj<typeof meta>;

/** SubscriptionCard [9305] 16–374 × 84–460, фон `gradient-subscription-card` (§12.5). */
const SUBSCRIPTION_CARD_FRAME = {
  background:
    'var(--gradient-subscription-card) 16px 84px / 358px 376px no-repeat, var(--gradient-page)',
} satisfies FrameParams;

const PLACE = { x: 111.67, y: 397 };

/**
 * «Отменить подписку» [9305], §12.5: кнопка по центру карточки, 397–441 по y; замер по x —
 * 111,67–278,33. Область — кнопка с запасом 5 px.
 */
export const Cancel9305: Story = {
  name: 'Отменить подписку (9305)',
  tags: ['visual'],
  parameters: {
    frame: SUBSCRIPTION_CARD_FRAME,
    visual: {
      ref: '9305',
      place: PLACE,
      region: { x: 106.67, y: 392, width: 176.67, height: 54 },
    } satisfies VisualParams,
  },
};

/** [уточнить] Скриншота нет (§12.7): текст `icon-muted`, нажатие отключено. */
export const Disabled: Story = {
  name: 'Недоступна',
  args: { disabled: true },
  parameters: { frame: SUBSCRIPTION_CARD_FRAME, visual: { place: PLACE } },
};

/** Нажатие (§12.7): `:active` утилиты `pressable` — scale(.97) + brightness(.96). */
export const Pressed: Story = {
  name: 'Нажата',
  args: { className: 'scale-97 brightness-96' },
  parameters: { frame: SUBSCRIPTION_CARD_FRAME, visual: { place: PLACE } },
};

/**
 * «Сбросить» внизу шторки «Категории» (вариант sheet): скриншота нет [уточнить] — геометрия
 * «Применить» (h 48, r ≈17), цвета «Отменить подписку». Ширина — колонка сетки чипов 171,5.
 */
export const Sheet: Story = {
  name: 'В шторке: «Сбросить»',
  args: { children: 'Сбросить', variant: 'sheet', className: 'w-[171.5px]' },
  parameters: { visual: { place: { x: 19, y: 650 } } satisfies VisualParams },
};

/** «Сбросить», когда снимать нечего: disabled. */
export const SheetDisabled: Story = {
  name: 'В шторке: «Сбросить», недоступна',
  args: { ...Sheet.args, disabled: true },
  parameters: Sheet.parameters,
};
