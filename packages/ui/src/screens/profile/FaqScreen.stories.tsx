// Истории экрана FAQ (этап 3.7) [9306–9313]: каждый следующий эталон раскрывает очередной пункт
// и прокручивает экран (прокрутка — из visual/refs.manifest.ts через screenVisual). Шаблон
// в ScreenStory (+ BottomNav, таб «Профиль»), сверка всего кадра. Тексты и список — TEXTS.md
// «FAQ приложения», ./story-data.tsx (общий с историями Accordion). Состояния без эталона —
// без тега `visual`.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { AccordionItem, AccordionItemSkeleton } from '../../cards/Accordion.tsx';
import { ScreenStory } from '../_layout/ScreenStory.tsx';
import { screenVisual } from '../_layout/screen-visual.ts';
import { FaqScreen } from './FaqScreen.tsx';
import { FAQ, FAQ_TEXTS } from './story-data.tsx';

const meta = {
  title: 'Screens/Faq',
  component: FaqScreen,
  args: {
    title: FAQ_TEXTS.title,
    backLabel: FAQ_TEXTS.back,
    subtitle: FAQ_TEXTS.subtitle,
  },
  render: (args) => (
    <ScreenStory nav={{ active: 'profile', favoritesCount: 0 }}>
      <FaqScreen {...args}>
        {args.busy
          ? [1, 2, 3, 4].map((key) => <AccordionItemSkeleton key={key} />)
          : FAQ.map((item) => (
              <AccordionItem key={item.value} value={item.value} question={item.question}>
                {item.answer}
              </AccordionItem>
            ))}
      </FaqScreen>
    </ScreenStory>
  ),
} satisfies Meta<typeof FaqScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Раскрыты первые `count` пунктов — так на 9306 (1) … 9313 (1–8). */
const opened = (count: number) => ({
  accordion: { defaultValue: FAQ.slice(0, count).map((item) => item.value) },
});

/**
 * 9306: шапка C, подзаголовок в две строки, раскрыт пункт 1 (131–397,67), пункты 2–4 закрыты;
 * под нав-баром — пункт 5.
 *
 * Тег `visual` — литералом в каждой истории: из spread индексатор Storybook его не видит
 * (см. Accordion.stories.tsx).
 */
export const Faq9306: Story = {
  name: 'FAQ: пункт 1 (9306)',
  tags: ['visual'],
  args: opened(1),
  parameters: { visual: screenVisual('9306') },
};

/** 9307 — прокрутка 269,33, раскрыты 1–2. */
export const Faq9307: Story = {
  name: 'FAQ: пункты 1–2 (9307)',
  tags: ['visual'],
  args: opened(2),
  parameters: { visual: screenVisual('9307') },
};

/** 9308 — прокрутка 473, раскрыты 1–3. */
export const Faq9308: Story = {
  name: 'FAQ: пункты 1–3 (9308)',
  tags: ['visual'],
  args: opened(3),
  parameters: { visual: screenVisual('9308') },
};

/** 9309 — прокрутка 703,33, раскрыты 1–4. */
export const Faq9309: Story = {
  name: 'FAQ: пункты 1–4 (9309)',
  tags: ['visual'],
  args: opened(4),
  parameters: { visual: screenVisual('9309') },
};

/** 9310 — прокрутка 899,67, раскрыты 1–5. */
export const Faq9310: Story = {
  name: 'FAQ: пункты 1–5 (9310)',
  tags: ['visual'],
  args: opened(5),
  parameters: { visual: screenVisual('9310') },
};

/** 9311 — прокрутка 1037, раскрыты 1–6. */
export const Faq9311: Story = {
  name: 'FAQ: пункты 1–6 (9311)',
  tags: ['visual'],
  args: opened(6),
  parameters: { visual: screenVisual('9311') },
};

/** 9312 — прокрутка 1186, раскрыты 1–7. */
export const Faq9312: Story = {
  name: 'FAQ: пункты 1–7 (9312)',
  tags: ['visual'],
  args: opened(7),
  parameters: { visual: screenVisual('9312') },
};

/** 9313 — прокрутка 1304, раскрыты все 8: конец страницы (низ FaqScreen). */
export const Faq9313: Story = {
  name: 'FAQ: пункты 1–8 (9313)',
  tags: ['visual'],
  args: opened(8),
  parameters: { visual: screenVisual('9313') },
};

/** Все пункты закрыты (скриншота нет). */
export const Collapsed: Story = {
  name: 'Все закрыты',
};

/** Загрузка (§12.7 loading): скелетоны карточек. [уточнить] Скриншота нет. */
export const Loading: Story = {
  name: 'Загрузка',
  args: { busy: true },
};

/** Не загрузилось (заглушка приложения, TEXTS.md) — на высоте пустого «Избранного» [9295]. */
export const Failed: Story = {
  name: 'Ошибка',
  args: { stateText: 'Не удалось загрузить. Проверьте подключение к интернету.' },
};
