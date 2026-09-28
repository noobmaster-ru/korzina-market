// Истории AppHeader (§12.7): развёрнутый хедер главной — 9294, 9326 (пиксельно одинаковы),
// 9319 (введён поиск, открыта клавиатура) и свернутый при прокрутке — 9325.
// Логотип и декор — ассеты заказчика: в кадре заглушки, на эталоне их закрывают маски
// манифеста (HERO_BRAND, у 9325 — декор над и под полем). Тексты — TEXTS.md.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FrameParams, VisualParams } from '../../visual/harness/shared.ts';
import { AppHeader, HeroFavButton } from './AppHeader.tsx';

const meta = {
  title: 'Navigation/AppHeader',
  component: AppHeader,
  args: {
    favoritesCount: 0,
    favoritesLabel: 'Избранное',
    search: { placeholder: 'Поиск' },
  },
  argTypes: {
    logo: { control: false },
    decor: { control: false },
    favoritesCount: { control: 'number' },
  },
} satisfies Meta<typeof AppHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Декор у кнопки-сердца, который маски манифеста (HERO_BRAND) оставляют в сравнении: светлые
 * фигуры `hero-decor` в рамке сердца 337,67–375 × 20,33–49,67. У нас декора нет (ассет
 * заказчика), поэтому их края закрыты своими масками — замеры в reason.
 */
const HEART_DECOR_MASKS: VisualParams['masks'] = [
  {
    x: 365.67,
    y: 45,
    width: 2,
    height: 4.67,
    reason:
      'Декор бренда: вертикальный край светлой фигуры x 366,67 (#1D89FD | #0A80FB) под ' +
      'кольцом счётчика, 45–49,67 — продолжение маски манифеста HERO_BRAND',
  },
  {
    x: 358.5,
    y: 20.33,
    width: 2,
    height: 1.34,
    reason:
      'Декор бренда: край фигуры x 359,5 (#288FFD | #0A80FB) над сердцем, 20,33–21,67 — ' +
      'продолжение маски манифеста HERO_BRAND',
  },
];

/**
 * Хедер 0–138 целиком и 5 px страницы под ним. Сравниваются: форма и край синей подложки,
 * сердце со счётчиком и поле поиска; логотип и декор — под масками манифеста.
 */
const EXPANDED: VisualParams = {
  region: { x: 0, y: 0, width: 390, height: 143 },
  masks: HEART_DECOR_MASKS,
};

/**
 * Главная [9294], §12.5: хедер 0–138, поиск 65–125, сердце справа. p95 0,33; цвет max 31 —
 * светлые фигуры декора, которые остаются в сравнении в рамке сердца (в кадре — ровный синий).
 */
export const Home9294: Story = {
  name: 'Главная (9294)',
  tags: ['visual'],
  parameters: { visual: { ref: '9294', ...EXPANDED } satisfies VisualParams },
};

/** Главная без подписки [9326]: хедер как 9294. */
export const Home9326: Story = {
  name: 'Главная без подписки (9326)',
  tags: ['visual'],
  parameters: { visual: { ref: '9326', ...EXPANDED } satisfies VisualParams },
};

/**
 * Поиск на главной [9319]: хедер без изменений (§12.5), в поле — «Штаны». Клавиатура ниже
 * 382,67 — вне области; курсор закрыт маской манифеста.
 */
export const Search9319: Story = {
  name: 'Поиск с текстом (9319)',
  tags: ['visual'],
  args: { search: { placeholder: 'Поиск', defaultValue: 'Штаны' } },
  parameters: { visual: { ref: '9319', ...EXPANDED } satisfies VisualParams },
};

/**
 * Экран, прокрученный под хедером: хедер — первый элемент скролл-контейнера (кадра), ниже —
 * контент высотой с экран, чтобы было что прокручивать.
 */
const scrolledRender: Story['render'] = (args) => (
  <>
    <AppHeader {...args} />
    <div className="h-1200 shrink-0" />
  </>
);

/**
 * Свернутый хедер [9325], §12.5: при прокрутке ≥ 51,33 строка с логотипом и сердцем уехала,
 * синяя полоса 0–83,33 (радиус 23) с полем на 13,67 закреплена. Манифест эталона сравнивает
 * только полосу и поле (0–83,67), декор над полем и под ним — его маски. Прокрутка 300 —
 * любая больше 51,33: на эталоне под полосой уже третий ряд плиток.
 */
export const Collapsed9325: Story = {
  // Остаток p95 0,67: край поля на эталоне на 0,33 выше (13,4 против 13,67), полоса (низ 83,33,
  // радиус 23) и текст совпали.
  name: 'Свернут при прокрутке (9325)',
  tags: ['visual'],
  render: scrolledRender,
  parameters: {
    visual: {
      ref: '9325',
      scrollY: 300,
      region: { x: 0, y: 0, width: 390, height: 83.67 },
    } satisfies VisualParams,
  },
};

/** Счётчик с двумя цифрами (скриншота нет): пилюля Badge hero растёт по ширине. */
export const Count12: Story = {
  name: 'Счётчик 12',
  args: { favoritesCount: 12 },
};

/**
 * Прокрутка на половину хода сворачивания (25): промежуточное состояние — полоса и радиус
 * между 9294 и 9325 [уточнить: анимации на скриншотах не видно, §12.7 Motion].
 */
export const HalfCollapsed: Story = {
  name: 'Сворачивается (прокрутка 25)',
  render: scrolledRender,
  parameters: { visual: { scrollY: 25 } satisfies VisualParams },
};

/** Синий хедер вокруг кнопки избранного (`brand-blue`). */
const HERO_FRAME = { background: 'var(--color-brand-blue)' } satisfies FrameParams;

/** HeroFavButton нажата (§12.7): `:active` утилиты `pressable` — scale(.97) + brightness(.96). */
export const FavPressed: Story = {
  name: 'Кнопка избранного нажата',
  render: () => (
    <HeroFavButton count={0} aria-label="Избранное" className="scale-97 brightness-96" />
  ),
  parameters: { frame: HERO_FRAME, visual: { place: { x: 338, y: 18 } } satisfies VisualParams },
};

/** [уточнить] HeroFavButton недоступна — скриншота нет (§12.7): сердце и счётчик α .6. */
export const FavDisabled: Story = {
  name: 'Кнопка избранного недоступна',
  render: () => <HeroFavButton count={0} aria-label="Избранное" disabled />,
  parameters: { frame: HERO_FRAME, visual: { place: { x: 338, y: 18 } } satisfies VisualParams },
};
