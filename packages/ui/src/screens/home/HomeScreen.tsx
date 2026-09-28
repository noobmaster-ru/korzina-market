// Главная (PLAN §2.2, §5.1, §12.5): экранный шаблон этапа 2, шаг 3. Эталоны: 9294 (есть доступ),
// 9326 (нет доступа), 9325 (нет доступа, прокручено — хедер свернут), 9319 (поиск на месте).
// Состав: AppHeader (сворачивается сам, §5.1) → по режиму:
// - `access` — InfoCard «ВАЖНО!» и плитки [9294];
// - `no-access` — SubscribeCard, «Горячие предложения» и плитки **без замка** [9326, решение 5];
// - `search` — выдача (сетка ProductCard, поля 12) вместо карточек и плиток, `/home?q=` [9319].
// Шаблон презентационный: данные, тексты (TEXTS.md) и колбэки — пропсами; роутера, запросов
// и стора нет — их подставит приложение (этап 3.2). BottomNav — в корневом лэйауте.
import type { ReactNode } from 'react';
import { CategoryGrid } from '../../cards/CategoryTile.tsx';
import { HotOffersCard, type HotOffersCardProps } from '../../cards/HotOffersCard.tsx';
import { InfoCard, type InfoCardProps } from '../../cards/InfoCard.tsx';
import { SubscribeCard, type SubscribeCardProps } from '../../cards/SubscribeCard.tsx';
import { AppHeader, type AppHeaderProps } from '../../navigation/AppHeader.tsx';
import { ProductResults, type SearchContent } from '../_layout/ProductResults.tsx';
import { TabScreen, type TabScreenProps } from '../_layout/TabScreen.tsx';

/** Режим с доступом [9294]: InfoCard и плитки. */
export interface HomeAccessContent {
  mode: 'access';
  /** Карточка «ВАЖНО!»: заголовок, плашка и текст — TEXTS.md «Главная, есть доступ». */
  info: InfoCardProps;
  /** Плитки разделов — `CategoryTile` (сетка `home` — в шаблоне). */
  tiles: ReactNode;
}

/** Режим без доступа [9326]: SubscribeCard, «Горячие предложения» и плитки без замка. */
export interface HomeNoAccessContent {
  mode: 'no-access';
  /** Карточка «Оформить подписку» (TEXTS.md «Главная, нет доступа», ⚠️ конфликт #5). */
  subscribe: SubscribeCardProps;
  /**
   * «Горячие предложения»: заголовок и `HotCarousel` с `ProductCardCompact` в `children`.
   * Нет горячих товаров — карточки нет: пустую карусель на скриншотах не показывают [уточнить].
   */
  hotOffers?: HotOffersCardProps | undefined;
  /** Плитки разделов — `CategoryTile`, как с доступом, без замка и размытия [решение 5]. */
  tiles: ReactNode;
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

export function HomeScreen({ header, content, ...props }: HomeScreenProps) {
  return (
    // AppHeader — в слоте `header` TabScreen: он сам `sticky; top: −51,33` (строка с логотипом
    // уезжает, полоса с поиском закрепляется, §5.1), его containing block — обёртка контента
    // на всю высоту, поэтому закрепление держится до конца прокрутки. Поля — у блоков: карточки
    // 10, «Горячие» 6, сетки — свои (плитки 10, выдача 12).
    <TabScreen header={<AppHeader {...header} />} {...props}>
      {content?.mode === 'access' && (
        <>
          {/* InfoCard 10–380 × 148–351: 10 под хедером (138 → 148), §12.5 [9294]. */}
          <InfoCard {...content.info} className="mx-10 mt-10" />
          {/* Плитки с 365: 14 под карточкой (351 → 365), §12.5 [9294]. */}
          <CategoryGrid variant="home" className="mt-14">
            {content.tiles}
          </CategoryGrid>
        </>
      )}
      {content?.mode === 'no-access' && (
        <>
          {/* SubscribeCard 10–380 × 148–374,33: 10 под хедером, §12.5 [9326]. */}
          <SubscribeCard {...content.subscribe} className="mx-10 mt-10" />
          {/* HotOffersCard 6–384 с 388,33: зазор 14, §12.5 [9326]. */}
          {content.hotOffers && <HotOffersCard {...content.hotOffers} className="mx-6 mt-14" />}
          {/* Плитки после «Горячих»: на 9326 они под нав-баром и за кадром, на 9325 — размыты
              с замком. Зазор взят как у карточек (14) [ждём скрин: продолжение главной]. */}
          <CategoryGrid variant="home" className="mt-14">
            {content.tiles}
          </CategoryGrid>
        </>
      )}
      {content?.mode === 'search' && (
        // Выдача с 166 (28 под хедером 138), поля 12, §12.5 [9319]. Текст состояния — с 236:
        // 98 под хедером.
        <ProductResults
          gutter={12}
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
