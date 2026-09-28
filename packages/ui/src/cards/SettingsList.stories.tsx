// Истории SettingsList / SettingsRow: «Настройки» и «FAQ» на «Профиле» [9296] — со сверкой;
// одна строка, длинный текст, недоступная и нажатая строки — без тега `visual`.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { CircleHelp, Settings } from 'lucide-react';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { SettingsList, SettingsRow } from './SettingsList.tsx';

const meta = {
  title: 'Cards/SettingsList',
  component: SettingsList,
  args: { children: null },
  argTypes: { children: { control: false } },
} satisfies Meta<typeof SettingsList>;

export default meta;
type Story = StoryObj<typeof meta>;

const PLACE = { x: 16, y: 317, width: 358 };

function ProfileRows({ pressed, disabled }: { pressed?: boolean; disabled?: boolean }) {
  return (
    <>
      <SettingsRow
        icon={Settings}
        title="Настройки"
        subtitle="Подписка и управление доступом"
        className={pressed ? 'scale-97 brightness-96' : undefined}
        disabled={disabled}
      />
      <SettingsRow icon={CircleHelp} title="FAQ" subtitle="Ответы на частые вопросы" />
    </>
  );
}

/**
 * «Настройки» и «FAQ» [9296]: карточка 16–374 × 317–463. Область — карточка с тенью до 490.
 *
 * Остаток (p95 0,75): только глифы — у подзаголовков 13/700 штрихи на iOS жирнее, конец
 * «доступом» расходится на ≈1 px. Заливка, разделитель и иконбоксы — в пределах ±1.
 */
export const Profile9296: Story = {
  name: 'Профиль (9296)',
  tags: ['visual'],
  render: () => (
    <SettingsList>
      <ProfileRows />
    </SettingsList>
  ),
  parameters: {
    visual: {
      ref: '9296',
      place: PLACE,
      region: { x: 10, y: 311, width: 370, height: 179 },
    } satisfies VisualParams,
  },
};

/** Одна строка (скриншота нет): разделителя нет, карточка 1 + 72 + 1. */
export const SingleRow: Story = {
  name: 'Одна строка',
  render: () => (
    <SettingsList>
      <SettingsRow icon={Settings} title="Настройки" subtitle="Подписка и управление доступом" />
    </SettingsList>
  ),
  parameters: { visual: { place: PLACE } satisfies VisualParams },
};

/** [уточнить] Длинный подзаголовок: одна строка + «…» (§12.3 `row-subtitle`). */
export const LongText: Story = {
  name: 'Длинный текст',
  render: () => (
    <SettingsList>
      <SettingsRow
        icon={Settings}
        title="Настройки подписки и уведомлений"
        subtitle="Подписка, автопродление, способы оплаты и управление доступом"
      />
    </SettingsList>
  ),
  parameters: { visual: { place: PLACE } satisfies VisualParams },
};

/** Нажатие «Настроек» (§12.7): `:active` утилиты `pressable` — scale(.97) + brightness(.96). */
export const Pressed: Story = {
  name: 'Нажата строка',
  render: () => (
    <SettingsList>
      <ProfileRows pressed />
    </SettingsList>
  ),
  parameters: { visual: { place: PLACE } satisfies VisualParams },
};

/** [уточнить] Недоступная строка (скриншота нет, §12.7): приглушена, нажатие отключено. */
export const Disabled: Story = {
  name: 'Недоступна строка',
  render: () => (
    <SettingsList>
      <ProfileRows disabled />
    </SettingsList>
  ),
  parameters: { visual: { place: PLACE } satisfies VisualParams },
};
