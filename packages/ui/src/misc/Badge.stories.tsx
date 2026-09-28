// Истории Badge / Counter. Сверка — на каждом скриншоте, где счётчик виден без перекрытий:
// nav — на всех экранах с нав-баром, кроме 9303 и 9320 (его закрывает подложка шторки)
// и 9325/9328 (в манифесте эталона сравнивается только верх экрана — режим с замком),
// tab — «Избранное» 9295, 9321, 9322, hero — синий хедер 9294, 9319, 9326.
// Соседние элементы (иконка нав-бара, активный круг, белое сердце хедера) рисуются подложкой
// истории по замерам, чтобы край счётчика сравнивался целиком, а не уходил под маску.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Heart } from 'lucide-react';
import type { FrameParams, VisualParams } from '../../visual/harness/shared.ts';
import { cx } from '../lib/cx.ts';
import { Badge, type BadgeProps } from './Badge.tsx';

const meta = {
  title: 'Misc/Badge',
  component: Badge,
  args: { variant: 'nav', count: 0 },
  argTypes: {
    variant: { control: 'inline-radio', options: ['nav', 'tab', 'hero'] },
    count: { control: 'number' },
    active: { control: 'boolean' },
  },
} satisfies Meta<typeof Badge>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Подложка nav: квадрат 44 активного круга нав-бара (9295: круг 219,33–263,33 ×
 * 643,67–687,67, центр 241,33; 665,67), в нём иконка `heart` 28 (§12.6, штрих 2 — замер
 * 9294: ядро 2 + сглаживание ≈2,5), бейдж — в (25; 0) от угла квадрата: на скриншотах
 * 244,33; 643,67, то есть (+12,5; −12,5) от центра круга. Сам нав-бар и позиционирование
 * бейджа — дело BottomNav.
 */
function NavSpot({ active, ...badge }: BadgeProps) {
  return (
    <div className="relative size-44">
      {active && <div className="absolute inset-0 rounded-round recipe-nav-active" />}
      <Heart
        aria-hidden
        size={28}
        strokeWidth={2}
        className={cx('absolute top-8 left-8', active ? 'text-white' : 'text-icon-nav')}
      />
      <Badge {...badge} className="absolute top-0 left-25" />
    </div>
  );
}

/** Фон нав-бара у бейджа: `nav-bg` поверх страницы, замер 9294 (254; 640) — #F8FAFD. */
const NAV_FRAME = { background: '#F8FAFD' } satisfies FrameParams;

/**
 * Бейдж Ø19 с запасом 5 px; подложка NavSpot стоит в углу квадрата 44 (219,33; y).
 * Нижняя строка нав-бара — y 643,67; на 9319 (клавиатура) — 307,67.
 */
function navVisual(ref: string, y = 643.67): VisualParams {
  return {
    ref,
    place: { x: 219.33, y },
    region: { x: 239.33, y: y - 5, width: 29, height: 29 },
  };
}

const navRender: Story['render'] = (args) => <NavSpot {...args} />;

/**
 * Нав-бар, сердце не активно, «0» [9294]. Бейдж пиксель в пиксель одинаков на всех экранах
 * с неактивным сердцем (кольцо — 244,33–263,33 × 643,67–662,67 на 28 скриншотах).
 */
export const Nav9294: Story = {
  name: 'nav «0» (9294)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9294') },
};

export const Nav9296: Story = {
  name: 'nav «0» (9296)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9296') },
};

export const Nav9297: Story = {
  name: 'nav «0» (9297)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9297') },
};

export const Nav9298: Story = {
  name: 'nav «0» (9298)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9298') },
};

export const Nav9299: Story = {
  name: 'nav «0» (9299)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9299') },
};

export const Nav9300: Story = {
  name: 'nav «0» (9300)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9300') },
};

export const Nav9301: Story = {
  name: 'nav «0» (9301)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9301') },
};

export const Nav9302: Story = {
  name: 'nav «0» (9302)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9302') },
};

export const Nav9305: Story = {
  name: 'nav «0» (9305)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9305') },
};

export const Nav9306: Story = {
  name: 'nav «0» (9306)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9306') },
};

export const Nav9307: Story = {
  name: 'nav «0» (9307)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9307') },
};

export const Nav9308: Story = {
  name: 'nav «0» (9308)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9308') },
};

export const Nav9309: Story = {
  name: 'nav «0» (9309)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9309') },
};

export const Nav9310: Story = {
  name: 'nav «0» (9310)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9310') },
};

export const Nav9311: Story = {
  name: 'nav «0» (9311)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9311') },
};

export const Nav9312: Story = {
  name: 'nav «0» (9312)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9312') },
};

export const Nav9313: Story = {
  name: 'nav «0» (9313)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9313') },
};

export const Nav9314: Story = {
  name: 'nav «0» (9314)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9314') },
};

/** Шторка «Категории» [9315]: нав-бар лежит поверх шторки и подложки, бейдж виден целиком. */
export const Nav9315: Story = {
  name: 'nav «0» (9315)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9315') },
};

export const Nav9316: Story = {
  name: 'nav «0» (9316)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9316') },
};

export const Nav9317: Story = {
  name: 'nav «0» (9317)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9317') },
};

export const Nav9318: Story = {
  name: 'nav «0» (9318)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9318') },
};

/** Поиск [9319]: нав-бар в 16 над клавиатурой, бейдж — 244,33; 307,67. */
export const Nav9319: Story = {
  name: 'nav «0», над клавиатурой (9319)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9319', 307.67) },
};

export const Nav9326: Story = {
  name: 'nav «0» (9326)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9326') },
};

export const Nav9327: Story = {
  name: 'nav «0» (9327)',
  tags: ['visual'],
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9327') },
};

/** Сердце — активный таб «Избранное» [9295]: бейдж поверх синего круга нав-бара. */
export const NavActive9295: Story = {
  name: 'nav «0», на активном круге (9295)',
  tags: ['visual'],
  args: { active: true },
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9295') },
};

/** «4» = 2 товара + 2 поставщика [9321]: круг тот же Ø19, цифра уже «0». */
export const NavActive9321: Story = {
  name: 'nav «4», на активном круге (9321)',
  tags: ['visual'],
  args: { active: true, count: 4 },
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9321') },
};

export const NavActive9322: Story = {
  name: 'nav «4», на активном круге (9322)',
  tags: ['visual'],
  args: { active: true, count: 4 },
  render: navRender,
  parameters: { frame: NAV_FRAME, visual: navVisual('9322') },
};

/**
 * Таб: счётчик 24 по высоте с запасом ≈5 px. Слева в области нет текста таба (он кончается
 * левее x = 118 / 328), фон — заливка таба у счётчика (замер).
 */
function tabVisual(ref: string, x: number): VisualParams {
  return {
    ref,
    place: { x, y: 91.33 },
    region: { x: x - 4.67, y: 86.33, width: 34.33, height: 34 },
  };
}

/** Фон активного таба у счётчика (`recipe-primary`, замер 9295 (120; 103) — #2B8FF8). */
const TAB_ACTIVE_FRAME = { background: '#2B8FF8' } satisfies FrameParams;
/** Фон неактивного таба у счётчика (`gradient-tab-inactive`, замер 9295 (330; 103) — #E9F3FE). */
const TAB_INACTIVE_FRAME = { background: '#E9F3FE' } satisfies FrameParams;
/**
 * Правый активный таб у счётчика темнее и с перепадом: 9322 (330; 103) — #2D90F8,
 * (360; 103) — #2085F8.
 */
const TAB_ACTIVE_RIGHT_FRAME = {
  background: 'linear-gradient(90deg, #2D90F8 328px, #2085F8 362px)',
} satisfies FrameParams;

/** Активный таб «Товары», «0» [9295]: счётчик 122,67–147,67 × 91,33–115,33. */
export const TabActive9295: Story = {
  name: 'tab активный «0» (9295)',
  tags: ['visual'],
  args: { variant: 'tab', active: true },
  parameters: { frame: TAB_ACTIVE_FRAME, visual: tabVisual('9295', 122.67) },
};

/** Неактивный таб «Поставщики», «0» [9295]: 332,67–357,67 × 91,33–115,33. */
export const TabInactive9295: Story = {
  name: 'tab неактивный «0» (9295)',
  tags: ['visual'],
  args: { variant: 'tab' },
  parameters: { frame: TAB_INACTIVE_FRAME, visual: tabVisual('9295', 332.67) },
};

/** Активный «Товары», «2» [9321]: пилюля уже — 123–147,33. */
export const TabActive9321: Story = {
  name: 'tab активный «2» (9321)',
  tags: ['visual'],
  args: { variant: 'tab', active: true, count: 2 },
  parameters: { frame: TAB_ACTIVE_FRAME, visual: tabVisual('9321', 123) },
};

export const TabInactive9321: Story = {
  name: 'tab неактивный «2» (9321)',
  tags: ['visual'],
  args: { variant: 'tab', count: 2 },
  parameters: { frame: TAB_INACTIVE_FRAME, visual: tabVisual('9321', 333) },
};

/** «Поставщики» активный [9322]: табы поменялись местами. */
export const TabInactive9322: Story = {
  name: 'tab неактивный «2» (9322)',
  tags: ['visual'],
  args: { variant: 'tab', count: 2 },
  parameters: { frame: TAB_INACTIVE_FRAME, visual: tabVisual('9322', 123) },
};

export const TabActive9322: Story = {
  name: 'tab активный «2» (9322)',
  tags: ['visual'],
  args: { variant: 'tab', active: true, count: 2 },
  parameters: { frame: TAB_ACTIVE_RIGHT_FRAME, visual: tabVisual('9322', 333) },
};

/**
 * Подложка hero: белое сердце HeroFavButton. [уточнить] Замер 9294 — Lucide `heart` 30 со
 * штрихом 3,5 (толщина 4,4 px, левый край 339, верх 21,67, низ 48,33), а не 22 из §12.6 —
 * это дело HeroFavButton, здесь подложка по замеру. Пилюля счётчика — в (11,67; 6) от угла:
 * на скриншоте белое 350,33–373,67 × 24,67–44, кольцо 1,33 снаружи.
 */
function HeroSpot(badge: BadgeProps) {
  return (
    <div className="relative h-31 w-38">
      <Heart aria-hidden size={31} strokeWidth={3.4} className="absolute top-0 left-0 text-white" />
      <Badge {...badge} className="absolute top-6 left-[11.67px]" />
    </div>
  );
}

const HERO_FRAME = { background: 'var(--color-brand-blue)' } satisfies FrameParams;

/**
 * Счётчик с запасом 3–4 px. Сердце левее x = 345 и декор бренда (маски манифеста: над
 * 20,33 и под 49,67) в область не входят; два края светлой фигуры декора, которые между
 * масками манифеста попадают в область, закрыты своими масками (замер — ниже).
 * Цвет в отчёте (p95 ≈25 уровней) — тоже декор: светлая фигура (#1D89FD–#288FFD) заливает
 * левую часть области, а фон кадра — ровный `brand-blue`; сама пилюля расходится на 1–3.
 * Геометрия пилюли по `measure --tol 0` совпала с эталоном: кольцо 349–375 × 23,33–45,33,
 * «0» 357,67–366 × 29,33–39,67. Остаток границ (p95 0,67 / 0,94) — сердце-подложка: Lucide
 * `heart` 31 вместо глифа HeroFavButton расходится с эталоном на 0,33–1 px.
 */
function heroVisual(ref: string): VisualParams {
  return {
    ref,
    place: { x: 338.67, y: 18.67 },
    region: { x: 345, y: 20.33, width: 34, height: 29.34 },
    masks: [
      {
        x: 365.67,
        y: 45,
        width: 2,
        height: 4.67,
        reason:
          'Декор бренда: вертикальный край светлой фигуры хедера x 366,67 (#1D89FD | #0A80FB) ' +
          'под кольцом, 45–49,67 — продолжение маски манифеста HERO_BRAND',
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
    ],
  };
}

const heroRender: Story['render'] = (args) => <HeroSpot {...args} />;

/** Счётчик у сердца в синем хедере [9294]. */
export const Hero9294: Story = {
  name: 'hero «0» (9294)',
  tags: ['visual'],
  args: { variant: 'hero' },
  render: heroRender,
  parameters: { frame: HERO_FRAME, visual: heroVisual('9294') },
};

/** Тот же хедер при поиске [9319]. */
export const Hero9319: Story = {
  name: 'hero «0» (9319)',
  tags: ['visual'],
  args: { variant: 'hero' },
  render: heroRender,
  parameters: { frame: HERO_FRAME, visual: heroVisual('9319') },
};

/** Главная без доступа [9326] — хедер тот же. */
export const Hero9326: Story = {
  name: 'hero «0» (9326)',
  tags: ['visual'],
  args: { variant: 'hero' },
  render: heroRender,
  parameters: { frame: HERO_FRAME, visual: heroVisual('9326') },
};

/**
 * [уточнить] Двузначных чисел на скриншотах нет: пилюля растёт по ширине на тех же полях.
 * Все три варианта рядом, без сверки.
 */
export const TwoDigits: Story = {
  name: 'Двузначное число',
  args: { count: 12 },
  render: (args) => (
    <div className="flex items-center gap-12 p-12">
      <Badge {...args} variant="nav" />
      <div className="rounded-20 recipe-primary p-8">
        <Badge {...args} variant="tab" active />
      </div>
      <div className="bg-tab-inactive p-8">
        <Badge {...args} variant="tab" />
      </div>
      <div className="bg-brand-blue p-8">
        <Badge {...args} variant="hero" />
      </div>
    </div>
  ),
  parameters: { visual: { place: { x: 16, y: 16 } } satisfies VisualParams },
};
