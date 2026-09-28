// Истории BottomNav (§12.7). Бар `fixed` — в кадре он стоит от низа кадра (декоратор делает кадр
// containing block), `place` не нужен. Сверка — на скриншотах, где бар виден без перекрытий;
// у 9303 и 9320 его закрывает подложка шторки. На 9325 (главная) и 9328 (каталог) бар виден
// целиком поверх размытой сетки — в compareOnly этих эталонов есть полоса бара (0–390 ×
// 622–718,67). Подписи табов — для скринридера (на скриншотах их нет, TEXTS.md их не даёт).
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { BottomNav } from './BottomNav.tsx';

const meta = {
  title: 'Navigation/BottomNav',
  component: BottomNav,
  args: {
    active: 'home',
    favoritesCount: 0,
    labels: { catalog: 'Каталог', home: 'Главная', favorites: 'Избранное', profile: 'Профиль' },
  },
  argTypes: {
    active: { control: 'inline-radio', options: ['catalog', 'home', 'favorites', 'profile'] },
    favoritesCount: { control: 'number' },
    bottomOffset: { control: 'number' },
  },
} satisfies Meta<typeof BottomNav>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Чёрные скругления экрана внизу эталона (9295: чёрное с x 0 на 663,67 до 16,33 на 708,67, дуга
 * R≈55) — это рамка экрана телефона, не webview. Попадают в нижние углы области бара; маски —
 * ступеньками по дуге с запасом ≈2 px, край бара (скругление 37) остаётся в сравнении.
 */
function screenCorners(bottom: number): NonNullable<VisualParams['masks']> {
  if (bottom < 700) return [];
  const reason = 'Скругление экрана iPhone (чёрный угол рамки, дуга R≈55) — не часть webview';
  return [
    { x: 3, y: 688, width: 4, height: 5, reason },
    { x: 3, y: 693, width: 6.5, height: 5, reason },
    { x: 3, y: 698, width: 10, height: 5, reason },
    { x: 3, y: 703, width: 16, height: 5.67, reason },
    { x: 383, y: 688, width: 4, height: 5, reason },
    { x: 380.5, y: 693, width: 6.5, height: 5, reason },
    { x: 377, y: 698, width: 10, height: 5, reason },
    { x: 371, y: 703, width: 16, height: 5.67, reason },
  ];
}

/**
 * Бар 9–381 × (низ − 74)…низ с запасом 6 px сбоку и сверху; снизу — 6 px тени `shadow-nav`.
 * `masks` — то, что просвечивает сквозь бар (контент экрана), со своими замерами.
 */
function navVisual(
  ref: string,
  masks: NonNullable<VisualParams['masks']> = [],
  bottom = 702.67,
): VisualParams {
  const top = bottom - 74;
  return {
    ref,
    region: { x: 3, y: top - 6, width: 384, height: 86 },
    masks: [...screenCorners(bottom + 6), ...masks],
  };
}

/**
 * Избранное, пусто [9295]: активно сердце, бейдж «0» поверх синего круга. Под баром — пусто.
 * Остаток p95 0,67 (на 9296 и 9322 так же): на этих трёх эталонах неактивные иконки на 0,67
 * выше, чем на остальных экранах (сетка 654–676,33 против 654,67–677); у нас — как у
 * большинства. Контур бара, круг и бейдж — в пределах 0,33.
 */
export const Favorites9295: Story = {
  name: 'Избранное, бейдж 0 (9295)',
  tags: ['visual'],
  args: { active: 'favorites' },
  parameters: { visual: navVisual('9295') },
};

/** Избранное, товары [9321]: «4» = 2 товара + 2 поставщика. Под баром — пусто. */
export const Favorites9321: Story = {
  name: 'Избранное, бейдж 4 (9321)',
  tags: ['visual'],
  args: { active: 'favorites', favoritesCount: 4 },
  parameters: { visual: navVisual('9321') },
};

/** Избранное, поставщики [9322]: как 9321. */
export const Favorites9322: Story = {
  name: 'Избранное, бейдж 4 (9322)',
  tags: ['visual'],
  args: { active: 'favorites', favoritesCount: 4 },
  parameters: { visual: navVisual('9322') },
};

/** Профиль [9296]: активен правый таб. Под баром — пусто. */
export const Profile9296: Story = {
  name: 'Профиль (9296)',
  tags: ['visual'],
  args: { active: 'profile' },
  parameters: { visual: navVisual('9296') },
};

/** «Настройки» [9305]: таб профиля. Под баром — пусто. */
export const Profile9305: Story = {
  name: 'Профиль, «Настройки» (9305)',
  tags: ['visual'],
  args: { active: 'profile' },
  parameters: { visual: navVisual('9305') },
};

/** «Настройки» без доступа [9327]: как 9305. */
export const Profile9327: Story = {
  name: 'Профиль, «Настройки» без доступа (9327)',
  tags: ['visual'],
  args: { active: 'profile' },
  parameters: { visual: navVisual('9327') },
};

/**
 * Экраны с контентом под баром и вокруг него (плитки, фото, карточки): контент просвечивает
 * сквозь `nav-bg` (α .95, §12.1) и лежит вплотную к краю бара снаружи — в истории его нет.
 * Поэтому область — внутренность бара 31–359 × (низ − 69,67)…(низ − 4): внутри скругления
 * (у x 31 бар — 631,9–699,5), с запасом ≥ 2,4 px до края; активный круг 44 крайних табов
 * (34,25–78,25 и 311,75–355,75) целиком в ней. Контур бара сверен на экранах без контента
 * (9295, 9296, 9305, 9321, 9322, 9327). `masks` — просвечивающий контент со своими замерами.
 */
const SHOW_THROUGH = (what: string) =>
  `Контент экрана под баром: текст ${what} просвечивает сквозь nav-bg (α .95, §12.1), ` +
  'в истории контента нет. Рамка — точки «только эталон» на карте границ + 1 px';

function contentVisual(
  ref: string,
  masks: NonNullable<VisualParams['masks']> = [],
  bottom = 702.67,
): VisualParams {
  return {
    ref,
    region: { x: 31, y: bottom - 69.67, width: 328, height: 65.67 },
    masks,
  };
}

/**
 * Главная [9294]: активен дом. Под баром — третий ряд плиток, их подписи «Обувь», «Сумки»,
 * «Головные уборы» просвечивают (#E0E2E5 на #F8FAFC) — маски по карте границ эталона
 * (точки «только эталон» с запасом 1 px). Маска «Головные» задевает низ иконки профиля
 * (глиф до 677,33) — иконка целиком сверена на 9295/9296.
 */
export const Home9294: Story = {
  name: 'Главная (9294)',
  tags: ['visual'],
  parameters: {
    visual: contentVisual('9294', [
      { x: 270, y: 674.67, width: 77.33, height: 12.67, reason: SHOW_THROUGH('«Головные»') },
      { x: 269.33, y: 689, width: 51.67, height: 9.67, reason: SHOW_THROUGH('«уборы»') },
      { x: 178.33, y: 677.67, width: 16, height: 9.67, reason: SHOW_THROUGH('«(Су)мки»') },
    ]),
  },
};

/** Главная без подписки [9326]: активен дом, под баром — карусель «Горячих предложений». */
export const Home9326: Story = {
  name: 'Главная без подписки (9326)',
  tags: ['visual'],
  parameters: { visual: contentVisual('9326') },
};

/**
 * Главная без подписки, прокручено [9325]: активен дом, под баром — размытая сетка плиток с замком
 * (её не переносим, решение 5): сквозь `nav-bg` она не даёт границ, контур бара сверяется целиком.
 */
export const Home9325: Story = {
  name: 'Главная без подписки, прокручено (9325)',
  tags: ['visual'],
  parameters: { visual: navVisual('9325') },
};

/** Каталог без подписки [9328]: активен каталог, под баром — размытая сетка. */
export const Catalog9328: Story = {
  name: 'Каталог без подписки (9328)',
  tags: ['visual'],
  args: { active: 'catalog' },
  parameters: { visual: navVisual('9328') },
};

/**
 * Поиск на главной [9319]: клавиатура открыта (фон клавиатуры с 382,67), бар — в 16 над ней:
 * 292,67–366,67, `bottomOffset` = 16 + 336. Клавиатуру не рисуем; под баром — фото выдачи.
 */
export const AboveKeyboard9319: Story = {
  name: 'Над клавиатурой (9319)',
  tags: ['visual'],
  args: { bottomOffset: 352 },
  parameters: { visual: contentVisual('9319', [], 366.67) },
};

/**
 * Каталог [9297]: активна сетка. Под баром — пятый ряд плиток, подписи «Товары для дома»,
 * «Косметика и парфюмер…», «Канцтовары» просвечивают — маски по карте границ эталона.
 * Маски задевают низ иконки профиля и кончик сердца (сверены на 9295/9296).
 */
export const Catalog9297: Story = {
  name: 'Каталог (9297)',
  tags: ['visual'],
  args: { active: 'catalog' },
  parameters: {
    visual: contentVisual('9297', [
      { x: 266.67, y: 672.67, width: 92.33, height: 14.33, reason: SHOW_THROUGH('«Канцтовары»') },
      { x: 204.67, y: 688.67, width: 38, height: 10, reason: SHOW_THROUGH('«парфюмер…»') },
      { x: 214, y: 674.67, width: 26.33, height: 10, reason: SHOW_THROUGH('«(Косм)етика и»') },
      {
        x: 170.67,
        y: 675.67,
        width: 23.33,
        height: 23,
        reason: SHOW_THROUGH('«(Товар)ы для дома»'),
      },
    ]),
  },
};

/** Категория, прокручено [9298]: таб каталога, под баром — строки подкатегорий. */
export const Catalog9298: Story = {
  name: 'Каталог: категория, прокручено (9298)',
  tags: ['visual'],
  args: { active: 'catalog' },
  parameters: { visual: contentVisual('9298') },
};

/** Категория [9299]: таб каталога, под баром — строка «Футболки и топы». */
export const Catalog9299: Story = {
  name: 'Каталог: категория (9299)',
  tags: ['visual'],
  args: { active: 'catalog' },
  parameters: { visual: contentVisual('9299') },
};

/**
 * Список товаров [9300]: таб каталога, под баром — цены и названия второго ряда. В допуске
 * 98,5 %: слабые точки просвечивающего названия у низа бара (282–299 × 695), без маски.
 */
export const Catalog9300: Story = {
  name: 'Каталог: список (9300)',
  tags: ['visual'],
  args: { active: 'catalog' },
  parameters: { visual: contentVisual('9300') },
};

/** Товар [9301]: таб каталога, под баром — PriceCard. */
export const Catalog9301: Story = {
  name: 'Каталог: товар (9301)',
  tags: ['visual'],
  args: { active: 'catalog' },
  parameters: { visual: contentVisual('9301') },
};

/** Товар, прокручено [9302]: таб каталога. */
export const Catalog9302: Story = {
  name: 'Каталог: товар, прокручено (9302)',
  tags: ['visual'],
  args: { active: 'catalog' },
  parameters: { visual: contentVisual('9302') },
};

/** Поставщики [9314]: таб каталога, под баром — строка поставщика. */
export const Catalog9314: Story = {
  name: 'Каталог: поставщики (9314)',
  tags: ['visual'],
  args: { active: 'catalog' },
  parameters: { visual: contentVisual('9314') },
};

/**
 * Шторка «Категории» [9315]: бар поверх шторки и подложки (манифест), виден целиком. Под ним —
 * подписи чипов последнего ряда шторки, просвечивают — маски по карте границ эталона
 * (верхняя задевает кончик сердца, сверено на 9295).
 */
export const Catalog9315: Story = {
  name: 'Каталог: поверх шторки (9315)',
  tags: ['visual'],
  args: { active: 'catalog' },
  parameters: {
    visual: contentVisual('9315', [
      {
        x: 214.33,
        y: 689.67,
        width: 109,
        height: 9,
        reason: SHOW_THROUGH('чипов шторки, 2-я строка'),
      },
      {
        x: 228.67,
        y: 674,
        width: 88.33,
        height: 11,
        reason: SHOW_THROUGH('чипов шторки, 1-я строка'),
      },
    ]),
  },
};

/** Поставщики, прокручено [9316]: таб каталога. */
export const Catalog9316: Story = {
  name: 'Каталог: поставщики, прокручено (9316)',
  tags: ['visual'],
  args: { active: 'catalog' },
  parameters: { visual: contentVisual('9316') },
};

/**
 * Страница поставщика [9317]: таб каталога, под баром — сетка товаров. В допуске 97,9 %:
 * просвечивающая цена у низа бара (157–188 × 688–698), без маски.
 */
export const Catalog9317: Story = {
  name: 'Каталог: поставщик (9317)',
  tags: ['visual'],
  args: { active: 'catalog' },
  parameters: { visual: contentVisual('9317') },
};

/** «Акции» [9318]: таб каталога, под баром — цены второго ряда. */
export const Catalog9318: Story = {
  name: 'Каталог: «Акции» (9318)',
  tags: ['visual'],
  args: { active: 'catalog' },
  parameters: { visual: contentVisual('9318') },
};

/**
 * FAQ [9306]: таб профиля, под баром — карточка «Можно ли оформить возврат?», начало вопроса
 * просвечивает — маска по карте границ эталона (задевает кончик сердца, сверено на 9295).
 */
export const Profile9306: Story = {
  name: 'Профиль: FAQ (9306)',
  tags: ['visual'],
  args: { active: 'profile' },
  parameters: {
    visual: contentVisual('9306', [
      { x: 214.67, y: 672.33, width: 47.33, height: 13, reason: SHOW_THROUGH('вопроса FAQ') },
    ]),
  },
};

export const Profile9307: Story = {
  name: 'Профиль: FAQ (9307)',
  tags: ['visual'],
  args: { active: 'profile' },
  parameters: { visual: contentVisual('9307') },
};

export const Profile9308: Story = {
  name: 'Профиль: FAQ (9308)',
  tags: ['visual'],
  args: { active: 'profile' },
  parameters: { visual: contentVisual('9308') },
};

export const Profile9309: Story = {
  name: 'Профиль: FAQ (9309)',
  tags: ['visual'],
  args: { active: 'profile' },
  parameters: { visual: contentVisual('9309') },
};

export const Profile9310: Story = {
  name: 'Профиль: FAQ (9310)',
  tags: ['visual'],
  args: { active: 'profile' },
  parameters: { visual: contentVisual('9310') },
};

export const Profile9311: Story = {
  name: 'Профиль: FAQ (9311)',
  tags: ['visual'],
  args: { active: 'profile' },
  parameters: { visual: contentVisual('9311') },
};

export const Profile9312: Story = {
  name: 'Профиль: FAQ (9312)',
  tags: ['visual'],
  args: { active: 'profile' },
  parameters: { visual: contentVisual('9312') },
};

export const Profile9313: Story = {
  name: 'Профиль: FAQ (9313)',
  tags: ['visual'],
  args: { active: 'profile' },
  parameters: { visual: contentVisual('9313') },
};

/** Нажатие (§12.7): `:active` утилиты `pressable` у таба — scale(.97) + brightness(.96). */
export const Pressed: Story = {
  name: 'Нажат таб',
  args: { active: 'catalog' },
  render: (args) => (
    <BottomNav
      {...args}
      className="[&_li:nth-child(2)_button]:scale-97 [&_li:nth-child(2)_button]:brightness-96"
    />
  ),
};
