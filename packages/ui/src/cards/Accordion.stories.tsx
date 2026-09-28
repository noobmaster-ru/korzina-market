// Истории Accordion: FAQ приложения [9306–9313] — со сверкой (каждый следующий скрин раскрывает
// очередной пункт и прокручивает экран, scrollY — из visual/refs.manifest.ts); все закрыты,
// интерактивный и нажатый пункт — без тега `visual`. Тексты — TEXTS.md, бренд — как на скриншотах
// («БАЗА», «БАЗЕ», «БАЗУ»); в приложении — {BRAND}, {BRAND_PREP}, {BRAND_ACC}. Список FAQ — общий
// с экранными историями (screens/profile/story-data.tsx).
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { refsManifest } from '../../visual/refs.manifest.ts';
import { FAQ } from '../screens/profile/story-data.tsx';
import { Accordion, AccordionItem } from './Accordion.tsx';

function FaqList({ open }: { open: string[] }) {
  return (
    <Accordion defaultValue={open}>
      {FAQ.map((item) => (
        <AccordionItem key={item.value} value={item.value} question={item.question}>
          {item.answer}
        </AccordionItem>
      ))}
    </Accordion>
  );
}

const meta = {
  title: 'Cards/Accordion',
  component: Accordion,
} satisfies Meta<typeof Accordion>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Карточки 16–374 с 131 (§12.5). */
const PLACE = { x: 16, y: 131, width: 358 };

/**
 * Первые n пунктов раскрыты — так на 9306 (1) … 9313 (1–8): каждый скрин раскрывает следующий
 * пункт и прокручивает экран (refs.manifest.ts). Под списком — поле 160, как у экрана над
 * нав-баром: без него прокрутка 9312/9313 упёрлась бы в конец списка.
 *
 * Общий остаток (p95 ≈1,0–1,05): штрихи глифов на iOS жирнее; положения карточек — в пределах
 * 0,33 (пункт 1 на 0,33 выше, пункт 5 — на 0,33 ниже, см. `pb` ответа в Accordion.tsx).
 *
 * Тег `visual` хелпер не ставит: статический индексатор Storybook видит только литерал `tags`
 * в самом экспорте, из spread он в index.json не попадает — и `test:visual`, `--all`, `--list`
 * пропустили бы историю. Поэтому `tags: ['visual']` пишется в каждой истории.
 */
function faqStory(ref: string, openCount: number, region: VisualParams['region']): Story {
  const open = FAQ.slice(0, openCount).map((item) => item.value);
  return {
    render: () => (
      <div className="pb-160">
        <FaqList open={open} />
      </div>
    ),
    parameters: {
      visual: {
        ref,
        place: PLACE,
        region,
        scrollY: refsManifest[ref]?.scrollY,
      } satisfies VisualParams,
    },
  };
}

/**
 * 9306: раскрыт пункт 1 (131–397,67), пункты 2–4 закрыты (82 / 64 / 62). Область — карточки
 * с 125 до 626: ниже, с 628,67, — нав-бар поверх пункта 4.
 */
export const Faq9306: Story = {
  name: 'Пункт 1 (9306)',
  tags: ['visual'],
  ...faqStory('9306', 1, { x: 10, y: 125, width: 370, height: 501 }),
};

/** 9307 (прокрутка 269,33): раскрыты 1–2. Область — от верха кадра до нав-бара. */
export const Faq9307: Story = {
  name: 'Пункты 1–2 (9307)',
  tags: ['visual'],
  ...faqStory('9307', 2, { x: 10, y: 0, width: 370, height: 626 }),
};

/** 9308 (прокрутка 473): раскрыты 1–3. */
export const Faq9308: Story = {
  name: 'Пункты 1–3 (9308)',
  tags: ['visual'],
  ...faqStory('9308', 3, { x: 10, y: 0, width: 370, height: 626 }),
};

/** 9309 (прокрутка 703,33): раскрыты 1–4. */
export const Faq9309: Story = {
  name: 'Пункты 1–4 (9309)',
  tags: ['visual'],
  ...faqStory('9309', 4, { x: 10, y: 0, width: 370, height: 626 }),
};

/**
 * 9310 (прокрутка 899,67): раскрыты 1–5. Остаток (p95 1,33): строка с «✔» в ответе 5 — на iOS
 * U+2714 рисуется другим шрифтом (жирная галочка ≈16 px против 11 в Chrome), слова за ним
 * сдвинуты; маскировать текст ответа не стали.
 */
export const Faq9310: Story = {
  name: 'Пункты 1–5 (9310)',
  tags: ['visual'],
  ...faqStory('9310', 5, { x: 10, y: 0, width: 370, height: 626 }),
};

/** 9311 (прокрутка 1037): раскрыты 1–6. Остаток (p95 1,37) — строка с «✔», как у 9310. */
export const Faq9311: Story = {
  name: 'Пункты 1–6 (9311)',
  tags: ['visual'],
  ...faqStory('9311', 6, { x: 10, y: 0, width: 370, height: 626 }),
};

/**
 * 9312 (прокрутка 1186): раскрыты 1–7, пункт 8 закрыт; под ним — пустой экран. Остаток
 * (p95 1,37) — строка с «✔» вверху кадра, как у 9310.
 */
export const Faq9312: Story = {
  name: 'Пункты 1–7 (9312)',
  tags: ['visual'],
  ...faqStory('9312', 7, { x: 10, y: 0, width: 370, height: 626 }),
};

/** 9313 (прокрутка 1304): раскрыты все 8. */
export const Faq9313: Story = {
  name: 'Пункты 1–8 (9313)',
  tags: ['visual'],
  ...faqStory('9313', 8, { x: 10, y: 0, width: 370, height: 626 }),
};

/**
 * Все пункты закрыты (скриншота нет: на 9306 первый уже раскрыт). Раскрываются по нажатию —
 * высота и поворот шеврона за 250 мс (значение по умолчанию, [уточнить] по видео-референсу);
 * при reduced motion — сразу.
 */
export const AllClosed: Story = {
  name: 'Все закрыты',
  render: () => <FaqList open={[]} />,
  parameters: { visual: { place: PLACE } satisfies VisualParams },
};

/** [уточнить] Недоступный пункт (скриншота нет, §12.7): шапка приглушена, не раскрывается. */
export const Disabled: Story = {
  name: 'Недоступен пункт',
  render: () => (
    <Accordion>
      <AccordionItem value="order" question="Как оформить заказ?" disabled>
        {FAQ[0]?.answer}
      </AccordionItem>
    </Accordion>
  ),
  parameters: { visual: { place: PLACE } satisfies VisualParams },
};

/** Нажатие шапки (§12.7): `:active` утилиты `pressable` — scale(.97) + brightness(.96). */
export const Pressed: Story = {
  name: 'Нажат пункт',
  render: () => (
    <Accordion>
      <AccordionItem
        value="order"
        question="Как оформить заказ?"
        className="[&_button]:scale-97 [&_button]:brightness-96"
      >
        {FAQ[0]?.answer}
      </AccordionItem>
    </Accordion>
  ),
  parameters: { visual: { place: PLACE } satisfies VisualParams },
};
