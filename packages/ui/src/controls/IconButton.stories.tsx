// Истории IconButton — образец для остальных компонентов §12.7 (как писать — README пакета).
// Истории с тегом `visual` и `parameters.visual.ref` сверяются с эталоном
// (`pnpm --filter @tema/ui visual:compare -- <id>`). Состояния без скриншота (disabled,
// pressed) — без тега: сравнивать не с чем.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ArrowLeft, ArrowUpDown, Heart } from 'lucide-react';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { IconButton } from './IconButton.tsx';

const meta = {
  title: 'Controls/IconButton',
  component: IconButton,
  args: { icon: ArrowLeft, 'aria-label': 'Назад' },
  argTypes: {
    icon: { control: false },
    size: { control: 'inline-radio', options: [44, 42] },
  },
} satisfies Meta<typeof IconButton>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Шапка товара [9301], §12.5 «Товар»: круги 44 на 10–54 и 334–378 по x (поля 10 и 12).
 * По y замер даёт 15,33–59,33 (в §12.5 записано 14,3–58,3): верхний край круга — строка
 * 15,33, линия фаски — 57,33–58,33, белая рамка снизу — 58,33–59,33. Так же на 9300 и 9314.
 * Область — круг с запасом 6 px.
 *
 * Остаточные расхождения (p95 0,33 px):
 * - на эталоне низ круга и тень под ним темнее на 3–6 уровней: поверх них лежит тень галереи
 *   (z-index 1, §5.1), а в кадре истории галереи нет;
 * - стрелка на эталоне на 0,33 px выше центра круга (центр 37,0 против 37,33);
 * - верхний край круга — белое на #F7F9FE, перепад у порога Собеля: 1–2 одиночные «красные»
 *   точки на нём дают max ≈4 px.
 */
export const Back9301: Story = {
  name: 'Назад (9301)',
  tags: ['visual'],
  parameters: {
    visual: {
      ref: '9301',
      place: { x: 10, y: 15.33 },
      region: { x: 4, y: 9.33, width: 56, height: 56.67 },
    } satisfies VisualParams,
  },
};

/**
 * Сердце [9301]. У конкурента глиф чуть уже Lucide `heart` (охват ≈20,3 против 22 px), все
 * границы при этом в пределах 0,75 px (p95 0,33).
 */
export const Heart9301: Story = {
  name: 'Избранное (9301)',
  tags: ['visual'],
  args: { icon: Heart, 'aria-label': 'Добавить в избранное' },
  parameters: {
    visual: {
      ref: '9301',
      place: { x: 334, y: 15.33 },
      region: { x: 328, y: 9.33, width: 56, height: 56.67 },
    } satisfies VisualParams,
  },
};

/** Сортировка в «Избранном» [9295], §12.5: круг 44 на 336–380 × 14–58. */
export const Sort9295: Story = {
  name: 'Сортировка (9295)',
  tags: ['visual'],
  args: { icon: ArrowUpDown, 'aria-label': 'Сортировка' },
  parameters: {
    visual: {
      ref: '9295',
      place: { x: 336, y: 14 },
      region: { x: 330, y: 8, width: 56, height: 56.67 },
    } satisfies VisualParams,
  },
};

/**
 * Сортировка в «Избранном», товары [9321], §12.5: круг 44 на 336–380 × 14–58 — как на 9295
 * (`measure col 358 --tol 0`: белая рамка с 14, линия фаски 56–57, рамка снизу 57–58; в задаче
 * записано 14,33–58,33 — по замеру 14–58). Область — круг с запасом 6 px.
 */
export const Sort9321: Story = {
  name: 'Сортировка (9321)',
  tags: ['visual'],
  args: { icon: ArrowUpDown, 'aria-label': 'Сортировка' },
  parameters: {
    visual: {
      ref: '9321',
      place: { x: 336, y: 14 },
      region: { x: 330, y: 8, width: 56, height: 56.67 },
    } satisfies VisualParams,
  },
};

/**
 * Сердце «в избранном» в шапке товара (ScreenHeader B): `pressed` → `aria-pressed="true"`, глиф
 * залит `favorite` #FE4F78 (§12.1 «активное сердце везде», 9321/9322). [ждём скрин] Нажатого
 * сердца в шапке товара на скриншотах нет — без ref; круг — как у обычной кнопки 44, [уточнить].
 */
export const HeartPressed: Story = {
  name: 'Избранное, в избранном',
  args: { icon: Heart, 'aria-label': 'В избранное', pressed: true },
  parameters: { visual: { place: { x: 334, y: 15.33 } } satisfies VisualParams },
};

/** Сердце-переключатель, не в избранном: `aria-pressed="false"`, вид как на 9301. */
export const HeartToggleOff: Story = {
  name: 'Избранное, переключатель выкл.',
  args: { icon: Heart, 'aria-label': 'В избранное', pressed: false },
  parameters: { visual: { place: { x: 334, y: 15.33 } } satisfies VisualParams },
};

/**
 * ScreenHeader C «Настройки» [9305], §12.5: круг 42 в (16; 20), стрелка 21 `#233044`.
 * Остаток: стрелка эталона на 0,33 px правее и ниже (p95 0,47 — сдвиг по диагонали);
 * max ≈8,6 px — две точки на слабом верхнем крае круга.
 */
export const Back42_9305: Story = {
  name: 'Назад, 42 (9305)',
  tags: ['visual'],
  args: { size: 42 },
  parameters: {
    visual: {
      ref: '9305',
      place: { x: 16, y: 20 },
      region: { x: 10, y: 14, width: 54, height: 54.67 },
    } satisfies VisualParams,
  },
};

/** [уточнить] Скриншота нет (§12.7): иконка `icon-muted`, нажатие отключено. */
export const Disabled: Story = {
  name: 'Недоступна',
  args: { disabled: true },
  parameters: { visual: { place: { x: 10, y: 15.33 } } satisfies VisualParams },
};

/**
 * Нажатие (§12.7): так выглядит `:active` утилиты `pressable` — scale(.97) + brightness(.96).
 * В статичной истории состояние задано теми же значениями напрямую.
 */
export const Pressed: Story = {
  name: 'Нажата',
  args: { className: 'scale-97 brightness-96' },
  parameters: { visual: { place: { x: 10, y: 15.33 } } satisfies VisualParams },
};
