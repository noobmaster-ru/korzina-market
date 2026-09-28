// Истории NoteCard: заметка под SubscriptionCard «Настроек» — с доступом [9305] и без доступа
// [9327], обе со сверкой; короткий текст — без тега `visual`.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FrameParams, VisualParams } from '../../visual/harness/shared.ts';
import { NoteCard } from './NoteCard.tsx';

const NOTE =
  'Отмена отключает будущие автоматические списания. Текущий статус доступа при этом не изменяется.';

const meta = {
  title: 'Cards/NoteCard',
  component: NoteCard,
  args: { children: NOTE },
  argTypes: { icon: { control: false } },
} satisfies Meta<typeof NoteCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Фон страницы вокруг заметки — замер 9305 (15; 510) и 9327 (15; 580): #EDF1F7 (у `gradient-page`
 * кадра здесь #EEF2F8). Рамка `note-border` отличается от фона всего на 6–8 уровней, и лишний
 * уровень фона делает её внешний край видимым для метрики границ, а на эталоне — нет.
 */
const PAGE_FRAME = { background: '#EDF1F7' } satisfies FrameParams;

/**
 * «Настройки» [9305]: 18–372 × 474–551. Область — карточка с запасом 5 px.
 * Маска над верхней рамкой: на эталоне там тень SubscriptionCard (зазор 460–474, над рамкой
 * #DCE2EA — темнее самой рамки #E3E6EC), поэтому край рамки там обратной полярности, а в истории
 * карточки подписки нет. Остальные края рамки и текст сравниваются.
 *
 * Остаток (p95 1,05): только глифы (13,4/700 на iOS жирнее, слова совпали в пределах 1 px).
 */
export const Settings9305: Story = {
  name: 'Настройки (9305)',
  tags: ['visual'],
  parameters: {
    frame: PAGE_FRAME,
    visual: {
      ref: '9305',
      place: { x: 18, y: 474, width: 354 },
      region: { x: 13, y: 469, width: 364, height: 87 },
      masks: [
        {
          x: 13,
          y: 469,
          width: 364,
          height: 5.33,
          reason: 'Тень SubscriptionCard над заметкой (460–474): соседнего элемента в истории нет',
        },
      ],
    } satisfies VisualParams,
  },
};

/**
 * «Настройки» без доступа [9327]: 18–372 × 545–622, через 14 после SubscriptionCard (§12.5 —
 * 14,3). Область — с запасом 5 px сверху и 4 снизу: с 628,67 — нав-бар, до 626 — его тень.
 * Маска над верхней рамкой — тень SubscriptionCard (531–545), как у 9305.
 * Остаток (p95 1,05) — как у 9305.
 */
export const NoAccess9327: Story = {
  name: 'Без доступа (9327)',
  tags: ['visual'],
  parameters: {
    frame: PAGE_FRAME,
    visual: {
      ref: '9327',
      place: { x: 18, y: 545, width: 354 },
      region: { x: 13, y: 540, width: 364, height: 86 },
      masks: [
        {
          x: 13,
          y: 540,
          width: 364,
          height: 5.33,
          reason: 'Тень SubscriptionCard над заметкой (531–545): соседнего элемента в истории нет',
        },
      ],
    } satisfies VisualParams,
  },
};

/** [уточнить] Короткий текст в одну строку (скриншота нет): высота по содержимому. */
export const ShortText: Story = {
  name: 'Короткий текст',
  args: { children: 'Отмена отключает будущие списания.' },
  parameters: {
    frame: PAGE_FRAME,
    visual: { place: { x: 18, y: 474, width: 354 } } satisfies VisualParams,
  },
};
