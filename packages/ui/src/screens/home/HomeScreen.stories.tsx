// Истории экрана «Главная» (этап 3.2): с доступом [9294], без доступа [9326] и прокрученная [9325],
// поиск на месте с клавиатурой [9319] и без неё [9459, этап 6.6], блоки ниже карточки — «ТОП
// товары недели» [9451], «ТОП поставщики недели» и FAQ [9453, 9454] (этап 6.5). Шаблон в ScreenStory (+ BottomNav, активна главная), сверка
// всего кадра (README, раздел «Экраны»). Тексты — TEXTS.md с брендом эталона, данные —
// ./story-data.tsx, карусель 9326 — общая с историей HotOffersCard.
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  erasedFixtureUrls,
  PHOTO_OVERLAYS,
  photoMasks,
} from '../../../visual/fixtures-manifest/product.ts';
import { HotCards9326, MASKS_9326, SCROLL_9326 } from '../../_fixtures/hot-9326.tsx';
import { MASKS_9451, SCROLL_9451, TopCards9451 } from '../../_fixtures/top-9451.tsx';
import { Accordion, AccordionItem } from '../../cards/Accordion.tsx';
import { HotCarousel } from '../../cards/HotCarousel.tsx';
import { ProductCard } from '../../cards/ProductCard.tsx';
import { SubscribeCard } from '../../cards/SubscribeCard.tsx';
import { SupplierList, SupplierRow } from '../../cards/SupplierList.tsx';
import { ScreenStory } from '../_layout/ScreenStory.tsx';
import { NAV_OVER_LOCKED_GRID, screenVisual } from '../_layout/screen-visual.ts';
import { FAQ } from '../profile/story-data.tsx';
import { SUPPLIERS_9314, SUPPLIERS_TEXTS } from '../suppliers/story-data.tsx';
import { type HomeBlocks, HomeScreen } from './HomeScreen.tsx';
import {
  HOME_HEADER,
  homeTiles,
  INFO_9294,
  SEARCH_9319,
  SEARCH_9459,
  SUBSCRIBE_9326,
} from './story-data.tsx';

const meta = {
  title: 'Screens/Home',
  component: HomeScreen,
  args: { header: HOME_HEADER },
  argTypes: { header: { control: false }, content: { control: false } },
} satisfies Meta<typeof HomeScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

type SearchItem = (typeof SEARCH_9319)[number];

/** Загрузчик выдачи: адреса фикстур без оверлеев эталона (`loaded.erased`). */
const searchLoader = (items: readonly SearchItem[]) => async () => ({
  erased: await erasedFixtureUrls(items.flatMap((item) => item.photos)),
});

/** Карточки выдачи; фото — стёртые загрузчиком адреса. */
function searchCards(items: readonly SearchItem[], loaded: Record<string, unknown>) {
  const erased = (loaded.erased ?? {}) as Record<string, string>;
  return items.map((item) => (
    <ProductCard
      key={item.id}
      href="#"
      favorite={false}
      favoriteLabel="В избранное"
      price={item.price}
      name={item.name}
      photos={item.photos.map((url) => erased[url] ?? url)}
    />
  ));
}

/** Маски фото выдачи: внутренность закрыта, открыты рамки, углы и оверлеи (как у ProductGrid). */
function searchMasks(fixtures: readonly string[]) {
  return fixtures.flatMap((name) => {
    const overlays = PHOTO_OVERLAYS[name];
    if (!overlays) throw new Error(`Нет оверлеев фикстуры ${name}`);
    return photoMasks(overlays);
  });
}

/** Прокрутить карусель при монтировании — как на эталоне. */
const scrolledTo = (left: number) => (element: HTMLDivElement | null) => {
  if (element) element.scrollLeft = left;
};

/**
 * Блоки главной (этап 6.5): «ТОП товары недели» с каруселью `carousel`, плитки, «ТОП поставщики
 * недели» — с доступом три строки поставщиков, без доступа карточка подписки внутри (замок
 * конкурента не переносим), «FAQ» — пункты FAQ приложения.
 */
function blocks(carousel: 'none' | '9326' | '9451', access: boolean): HomeBlocks {
  return {
    topProducts:
      carousel === 'none'
        ? undefined
        : {
            badge: { icon: 'star', label: 'ТОП' },
            title: 'товары недели',
            onOpenAll: () => {},
            children:
              carousel === '9326' ? (
                <HotCarousel ref={scrolledTo(SCROLL_9326)}>
                  <HotCards9326 />
                </HotCarousel>
              ) : (
                <HotCarousel ref={scrolledTo(SCROLL_9451)}>
                  <TopCards9451 />
                </HotCarousel>
              ),
          },
    tiles: homeTiles(),
    topSuppliers: {
      badge: { icon: 'package', label: 'ТОП' },
      title: 'поставщики недели',
      muted: !access,
      onOpenAll: () => {},
      children: access ? (
        <SupplierList>
          {SUPPLIERS_9314.slice(0, 3).map(({ id, ...row }) => (
            <SupplierRow
              key={id}
              {...row}
              favorite={false}
              favoriteLabel={SUPPLIERS_TEXTS.favoriteLabel}
            />
          ))}
        </SupplierList>
      ) : (
        <SubscribeCard {...SUPPLIERS_TEXTS.locked} />
      ),
    },
    faq: {
      badge: { label: 'FAQ' },
      title: 'Ответы на вопросы',
      children: (
        <Accordion variant="home">
          {FAQ.map((item) => (
            <AccordionItem
              key={item.value}
              value={item.value}
              variant="home"
              question={item.question}
            >
              {item.answer}
            </AccordionItem>
          ))}
        </Accordion>
      ),
    },
  };
}

/** Контент главной без доступа [9326]: SubscribeCard и блоки, карусель — как на эталоне. */
function noAccessContent(carousel: '9326' | '9451' = '9451') {
  return { mode: 'no-access' as const, subscribe: SUBSCRIBE_9326, ...blocks(carousel, false) };
}

/**
 * Прежний вид блока на 9326 — «🔥 Горячие предложения» с бейджами Hot; с 30.09.2026 — «⭐ ТОП
 * товары недели» [9451, решение заказчика]. Строка заголовка блока — под маской; бейджи Hot —
 * под масками внутренности фото (`hotCardMasks`).
 */
const OLD_HOT_REASON =
  'на 9326 — прежние «Горячие предложения», у нас «ТОП товары недели» по 9451 (решение ' +
  'заказчика 30.09.2026)';
const OLD_HOT_9326 = [
  { x: 16, y: 399.33, width: 358, height: 38, reason: `Шапка блока: ${OLD_HOT_REASON}` },
  // Края карточки: у прежней — без рамки и с тёплой полосой сверху, у новой — поверхность
  // SectionCard с рамкой (сверяется на 9451).
  { x: 0, y: 382.33, width: 12, height: 239.67, reason: `Левый край карточки: ${OLD_HOT_REASON}` },
  {
    x: 378,
    y: 382.33,
    width: 12,
    height: 239.67,
    reason: `Правый край карточки: ${OLD_HOT_REASON}`,
  },
  { x: 12, y: 382.33, width: 366, height: 12, reason: `Верх карточки: ${OLD_HOT_REASON}` },
  // Подписи под ценой: у нового вида 13/800 через 7 после цены (видны над нав-баром), у прежнего
  // — ниже, под баром; под баром у нового блока — полоса прокрутки и низ карточки (718,33).
  { x: 12, y: 608, width: 366, height: 20.67, reason: `Подписи карточек: ${OLD_HOT_REASON}` },
  { x: 0, y: 702.67, width: 390, height: 16, reason: `Низ блока под нав-баром: ${OLD_HOT_REASON}` },
  // Бейджи Hot у левого верхнего угла фото (50,67×21 в 7 от края рамки) — в новом блоке их нет.
  ...[21, 41.67, 177.33, 313].map((left) => ({
    x: left,
    y: 443.33,
    width: 62,
    height: 34,
    reason: `Бейдж Hot: ${OLD_HOT_REASON}`,
  })),
];

/** Главная с доступом [9294]: хедер, «ВАЖНО!», два ряда плиток над нав-баром. */
export const Access9294: Story = {
  name: 'С доступом (9294)',
  tags: ['visual'],
  render: (args) => (
    <ScreenStory nav={{ active: 'home', favoritesCount: 0 }}>
      <HomeScreen
        {...args}
        content={{ mode: 'access', info: INFO_9294, ...blocks('none', true) }}
      />
    </ScreenStory>
  ),
  parameters: { visual: screenVisual('9294') },
};

/**
 * Главная без доступа [9326]: «Оформить подписку» и блок «ТОП товары недели» (на эталоне —
 * прежние «Горячие предложения»: шапка и бейджи Hot под масками), плитки ниже кадра.
 */
export const NoAccess9326: Story = {
  name: 'Без доступа (9326)',
  tags: ['visual'],
  render: (args) => (
    <ScreenStory nav={{ active: 'home', favoritesCount: 0 }}>
      <HomeScreen {...args} content={noAccessContent('9326')} />
    </ScreenStory>
  ),
  parameters: { visual: screenVisual('9326', { masks: [...MASKS_9326, ...OLD_HOT_9326] }) },
};

/**
 * Главная без доступа, прокручена [9325]: строка с логотипом ушла, полоса с поиском закреплена.
 * Манифест сравнивает хедер и полосу нав-бара; полоса закрыта: сетку сквозь бар конкурент
 * размывает под замком, мы её показываем [решение 5] (`NAV_OVER_LOCKED_GRID`). Остаётся хедер.
 * Прокрутка — любая больше 51,33 (как у AppHeader 9325).
 */
export const Scrolled9325: Story = {
  name: 'Без доступа, прокручено (9325)',
  tags: ['visual'],
  render: (args) => (
    <ScreenStory nav={{ active: 'home', favoritesCount: 0 }}>
      <HomeScreen {...args} content={noAccessContent()} />
    </ScreenStory>
  ),
  parameters: { visual: screenVisual('9325', { scrollY: 300, masks: [NAV_OVER_LOCKED_GRID] }) },
};

/**
 * Плитки под «ТОП товарами» [9451]: у конкурента без доступа — под вуалью и замком, у нас
 * видны [решение 5]. Сверяются истории плиток и 9294.
 */
const LOCKED_TILES_9451 = {
  x: 0,
  y: 436,
  width: 390,
  height: 186,
  reason: 'Плитки: у конкурента под вуалью и замком, у нас видны [решение 5]',
};

/**
 * Низ карточки над блоком под свёрнутым хедером [9451]: у конкурента светлый с фаской (#F4F6F7,
 * линия #E7EBF0 на 86,33, низ 88,33 — зазор до блока 11,67), у нас — низ жёлтой SubscribeCard
 * (86, зазор 14, как на 9326). Какая карточка над блоком в новой версии, по кадрам не видно
 * [уточнить].
 */
const CARD_ABOVE_9451 = {
  x: 0,
  y: 83.67,
  width: 390,
  height: 16,
  reason:
    'Низ карточки над блоком: у конкурента светлый (что за карточка — не видно), у нас ' +
    'SubscribeCard 9326 [уточнить]',
};

/**
 * «ТОП товары недели» [9451]: хедер свёрнут, блок с 100 (прокрутка 288,33: SubscribeCard
 * 148–374,33, блок с 388,33), карусель прокручена на 150. Маски — внутренность фото и зоны
 * гашения (`MASKS_9451`), низ карточки над блоком, плитки ниже блока и нав-бар над ними.
 */
export const TopProducts9451: Story = {
  name: 'Без доступа: «ТОП товары недели» (9451)',
  tags: ['visual'],
  render: (args) => (
    <ScreenStory nav={{ active: 'home', favoritesCount: 0 }}>
      <HomeScreen {...args} content={noAccessContent('9451')} />
    </ScreenStory>
  ),
  parameters: {
    visual: screenVisual('9451', {
      scrollY: 288.33,
      masks: [...MASKS_9451, CARD_ABOVE_9451, LOCKED_TILES_9451, NAV_OVER_LOCKED_GRID],
    }),
  },
};

/**
 * Внутренность «ТОП поставщиков» без доступа [9453] и всё ниже: у конкурента — размытые строки
 * под вуалью, замок и текст (коробка 169,67–475,33), у нас — карточка подписки [решение 5,
 * решение заказчика 30.09.2026]. Она ниже коробки, поэтому низ блока и FAQ у нас выше — FAQ
 * сверяет 9454.
 */
const LOCKED_SUPPLIERS_9453 = {
  x: 0,
  y: 163,
  width: 390,
  height: 555.67,
  reason:
    'Строки поставщиков без доступа: у конкурента размыты под замком, у нас карточка подписки ' +
    '(решение 5, решение заказчика 30.09.2026) — она ниже, и FAQ под блоком и сквозь нав-бар ' +
    'выше (FAQ сверяет 9454, нав-бар — истории BottomNav)',
};

/**
 * «ТОП поставщики недели» без доступа [9453]: шапка приглушена, блок с 106 (прокрутка 1383,47:
 * у нас блок с 1489,47). Сверяются шапка блока и его верх; ниже — маска.
 */
export const TopSuppliers9453: Story = {
  name: 'Без доступа: «ТОП поставщики недели», FAQ (9453)',
  tags: ['visual'],
  render: (args) => (
    <ScreenStory nav={{ active: 'home', favoritesCount: 0 }}>
      <HomeScreen {...args} content={noAccessContent('9451')} />
    </ScreenStory>
  ),
  parameters: {
    visual: screenVisual('9453', { scrollY: 1383.47, masks: [LOCKED_SUPPLIERS_9453] }),
  },
};

/**
 * FAQ [9454]: блок с 78 (под свёрнутым хедером; прокрутка 1704,11 — у нас блок с 1782,11),
 * пункты с 137 через 9: 56,67 / 81,67 / 63,67 / 56,67 / 56,33 / 56,67 / 63,67 (1–3 строки).
 */
export const Faq9454: Story = {
  name: 'Без доступа: FAQ (9454)',
  tags: ['visual'],
  render: (args) => (
    <ScreenStory nav={{ active: 'home', favoritesCount: 0 }}>
      <HomeScreen {...args} content={noAccessContent('9451')} />
    </ScreenStory>
  ),
  parameters: { visual: screenVisual('9454', { scrollY: 1704.11 }) },
};

/**
 * [уточнить] С доступом: «ВАЖНО!» и те же блоки — «ТОП товары», плитки, три поставщика недели,
 * FAQ (решение заказчика 30.09.2026); скриншота нет.
 */
export const AccessBlocks: Story = {
  name: 'С доступом: блоки',
  render: (args) => (
    <ScreenStory nav={{ active: 'home', favoritesCount: 0 }}>
      <HomeScreen
        {...args}
        content={{ mode: 'access', info: INFO_9294, ...blocks('9451', true) }}
      />
    </ScreenStory>
  ),
};

/**
 * Поиск на месте [9319]: в поле «Штаны», выдача с 166 (поля 12), нав-бар над клавиатурой: низ на
 * 366,67, то есть отступ 16 + 336. Клавиатуру (ниже 382,33) манифест не сравнивает. Фото — фикстуры
 * этого же эталона: внутренность закрыта масками, открыты рамки, углы и оверлеи (как у ProductGrid).
 */
export const Search9319: Story = {
  name: 'Поиск (9319)',
  tags: ['visual'],
  loaders: [searchLoader(SEARCH_9319)],
  render: (args, { loaded }) => (
    <ScreenStory nav={{ active: 'home', favoritesCount: 0, bottomOffset: 352 }}>
      <HomeScreen
        {...args}
        header={{ ...HOME_HEADER, search: { placeholder: 'Поиск', defaultValue: 'Штаны' } }}
        content={{ mode: 'search', results: searchCards(SEARCH_9319, loaded) }}
      />
    </ScreenStory>
  ),
  parameters: {
    visual: screenVisual('9319', {
      masks: searchMasks(['product-search-1', 'product-search-2']),
    }),
  },
};

/**
 * Поиск на месте без клавиатуры [9459]: «Трусы», хедер не сворачивается, выдача с 166 (поля 12),
 * ряд 2 — с 470,33; названия ряда 1 — в две строки. Ряд 2 уходит под нав-бар: внутренность фото
 * под маской и там, открыты рамки, углы и сердца.
 */
export const Search9459: Story = {
  name: 'Поиск, без клавиатуры (9459)',
  tags: ['visual'],
  loaders: [searchLoader(SEARCH_9459)],
  render: (args, { loaded }) => (
    <ScreenStory nav={{ active: 'home', favoritesCount: 4 }}>
      <HomeScreen
        {...args}
        header={{
          ...HOME_HEADER,
          favoritesCount: 4,
          search: { placeholder: 'Поиск', defaultValue: 'Трусы' },
        }}
        content={{ mode: 'search', results: searchCards(SEARCH_9459, loaded) }}
      />
    </ScreenStory>
  ),
  parameters: {
    visual: screenVisual('9459', {
      masks: searchMasks([1, 2, 3, 4].map((n) => `product-search-9459-${n}`)),
    }),
  },
};

/** Данных старта ещё нет (bootstrap): только хедер. [уточнить] Скриншота нет. */
export const Loading: Story = {
  name: 'Загрузка',
  render: (args) => (
    <ScreenStory nav={{ active: 'home', favoritesCount: 0 }}>
      <HomeScreen {...args} />
    </ScreenStory>
  ),
};
