// Главная (PLAN §2.2, §5.1, §12.5): экранный шаблон этапа 2, шаг 3. Эталоны: 9294 (есть доступ),
// 9326 (нет доступа), 9325 (нет доступа, прокручено — хедер свернут), 9319 (поиск на месте),
// 9451, 9453, 9454 (нет доступа, прокручено: блоки ниже, этап 6.5).
// Состав: AppHeader (сворачивается сам, §5.1) → по режиму:
// - `access` — InfoCard «ВАЖНО!» [9294] и блоки;
// - `no-access` — SubscribeCard [9326] и те же блоки, плитки **без замка** [решение 5];
// - `search` — выдача (сетка ProductCard, поля 12) вместо карточек и блоков, `/home?q=` [9319].
// Блоки — и с доступом, и без (решение заказчика 30.09.2026): «ТОП товары недели» [9451] →
// плитки → «ТОП поставщики недели» [9453] → «FAQ» [9453, 9454].
// Шаблон презентационный: данные, тексты (TEXTS.md) и колбэки — пропсами; роутера, запросов
// и стора нет — их подставит приложение (этап 3.2). BottomNav — в корневом лэйауте.
import type { ReactNode } from 'react';
import { CategoryGrid } from '../../cards/CategoryTile.tsx';
import { HomeSection, type HomeSectionProps } from '../../cards/HomeSection.tsx';
import { InfoCard, type InfoCardProps } from '../../cards/InfoCard.tsx';
import { SubscribeCard, type SubscribeCardProps } from '../../cards/SubscribeCard.tsx';
import { AppHeader, type AppHeaderProps } from '../../navigation/AppHeader.tsx';
import { ProductResults, type SearchContent } from '../_layout/ProductResults.tsx';
import { TabScreen, type TabScreenProps } from '../_layout/TabScreen.tsx';

/** Блоки под первой карточкой — одни и те же с доступом и без (решение заказчика 30.09.2026). */
export interface HomeBlocks {
  /**
   * «⭐ ТОП товары недели» [9451]: HomeSection с `HotCarousel` (Hot-товары) в `children`. Нет
   * товаров — блока нет: пустую карусель на скриншотах не показывают [уточнить].
   */
  topProducts?: HomeSectionProps | undefined;
  /** Плитки разделов — `CategoryTile` (сетка `home` — в шаблоне), без замка и размытия [решение 5]. */
  tiles: ReactNode;
  /**
   * «📦 ТОП поставщики недели» [9453]: первые три поставщика с флагом «ТОП»; без доступа —
   * карточка подписки внутри блока (замок конкурента не переносим). Нет поставщиков — блока нет.
   */
  topSuppliers?: HomeSectionProps | undefined;
  /**
   * «FAQ Ответы на вопросы» [9453, 9454]: в `children` — список `Accordion variant="home"`
   * с пунктами FAQ приложения. Accordion (Base UI) шаблон не импортирует: блок ниже плиток,
   * приложение может грузить его отдельным чанком (бюджет старта §5.3).
   */
  faq?: HomeSectionProps | undefined;
}

/** Режим с доступом [9294]: InfoCard и блоки. */
export interface HomeAccessContent extends HomeBlocks {
  mode: 'access';
  /** Карточка «ВАЖНО!»: заголовок, плашка и текст — TEXTS.md «Главная, есть доступ». */
  info: InfoCardProps;
}

/** Режим без доступа [9326]: SubscribeCard и блоки, плитки без замка. */
export interface HomeNoAccessContent extends HomeBlocks {
  mode: 'no-access';
  /** Карточка «Оформить подписку» (TEXTS.md «Главная, нет доступа», ⚠️ конфликт #5). */
  subscribe: SubscribeCardProps;
}

/**
 * Поиск на месте [9319], `/home?q=`: выдача — карточки `ProductCard` без заголовка (§6.2
 * `/v1/search`). Пустая выдача, загрузка и подгрузка — [уточнить] (PLAN §6.3): приложение
 * передаёт в `results` то, что нужно показать (скелетоны `ProductCardSkeleton` и т. п.).
 */
export type HomeSearchContent = SearchContent;

export type HomeContent = HomeAccessContent | HomeNoAccessContent | HomeSearchContent;

// `content` — ещё и HTML-атрибут `<div content>` (строка): свой проп его заменяет.
export interface HomeScreenProps
  extends Omit<TabScreenProps, 'children' | 'header' | 'pinned' | 'content'> {
  /**
   * Синий хедер: логотип и декор (ассеты заказчика), счётчик избранного, hero-поиск (в режиме
   * `search` — со значением запроса). Хедер `sticky` и сворачивается по прокрутке экрана [9325].
   */
  header: AppHeaderProps;
  /** Нет — данных старта ещё нет (bootstrap): только хедер. */
  content?: HomeContent | undefined;
}

/**
 * Блоки: карточки 6–384 (поля 6), зазоры 14, как SubscribeCard → «ТОП товары» [9326: 374,33 →
 * 388,33]; перед FAQ — 13,33 [9453: низ «ТОП поставщиков» 510,33, FAQ с 523,67]. После плиток
 * зазор не виден ни на одном кадре — 14 [уточнить].
 */
function Blocks({ topProducts, tiles, topSuppliers, faq }: HomeBlocks) {
  return (
    <>
      {topProducts && <HomeSection {...topProducts} className="mx-6 mt-14" />}
      <CategoryGrid variant="home" className="mt-14">
        {tiles}
      </CategoryGrid>
      {topSuppliers && <HomeSection {...topSuppliers} className="mx-6 mt-14" />}
      {faq && (
        <HomeSection {...faq} className="mx-6 mt-[13.33px]">
          {/* Пункты с 582,67 [9453]: 14 под строкой заголовка (зазор блока 12 + 2), 22,67–367,33
              — на 1,67 уже содержимого блока. */}
          <div className="mx-[1.67px] mt-2">{faq.children}</div>
        </HomeSection>
      )}
    </>
  );
}

export function HomeScreen({ header, content, ...props }: HomeScreenProps) {
  return (
    // AppHeader — в слоте `header` TabScreen: он сам `sticky; top: −51,33` (строка с логотипом
    // уезжает, полоса с поиском закрепляется, §5.1), его containing block — обёртка контента
    // на всю высоту, поэтому закрепление держится до конца прокрутки. Поля — у блоков: карточки
    // 10, «Горячие» 6, сетки — свои (плитки 10, выдача 12).
    <TabScreen header={<AppHeader {...header} />} {...props}>
      {content?.mode === 'access' && (
        <>
          {/* InfoCard 10–380 × 148–351: 10 под хедером (138 → 148), §12.5 [9294]. Плитки — с 365:
              14 под карточкой, если блока «ТОП товары» нет. */}
          <InfoCard {...content.info} className="mx-10 mt-10" />
          <Blocks {...content} />
        </>
      )}
      {content?.mode === 'no-access' && (
        <>
          {/* SubscribeCard 10–380 × 148–374,33: 10 под хедером, §12.5 [9326]. */}
          <SubscribeCard {...content.subscribe} className="mx-10 mt-10" />
          <Blocks {...content} />
        </>
      )}
      {content?.mode === 'search' && (
        // Выдача с 166 (28 под хедером 138), поля 12, §12.5 [9319]. Текст состояния — с 236:
        // 98 под хедером.
        <ProductResults
          gutter={12}
          content={content.content}
          footer={content.footer}
          stateText={content.stateText}
          busy={content.busy}
          className="mt-28"
          stateClassName="mt-98"
        >
          {content.results}
        </ProductResults>
      )}
    </TabScreen>
  );
}
