import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { HotCarousel, ProductCardCompactSkeleton, SubscribeCard } from '@tema/ui';
import type { HomeBlocks, HomeContent } from '@tema/ui/screens';
import { HomeScreen } from '@tema/ui/screens';
import { lazy, Suspense, useEffect } from 'react';
import { hasAccessNow, isPaymentRequired } from '../../api/access.ts';
import { useBootstrap } from '../../api/bootstrap.ts';
import { hotProductsQuery, useApi } from '../../api/catalog.ts';
import { faqQuery } from '../../api/profile.ts';
import { topSuppliersQuery } from '../../api/suppliers.ts';
import { useCatalogSearch } from '../../catalog/catalog-search.tsx';
import { useProductCards } from '../../catalog/product-cards.tsx';
import { skeletons } from '../../catalog/product-grid.tsx';
import { useTiles } from '../../catalog/tiles.tsx';
import { preloadPaywall } from '../../shell/Paywall.tsx';
import { useScreen } from '../../shell/screen-context.tsx';
import { useShell } from '../../shell/shell-context.ts';
import { HOME_TEXTS, SUPPLIERS_TEXTS } from '../../texts.ts';

// Главная (PLAN §2.2, этапы 3.2, 6.5): синий хедер со сворачиванием [9325] и поиском на месте
// [9319], дальше по доступу:
// - есть доступ — InfoCard «ВАЖНО!» [9294];
// - нет доступа — SubscribeCard [9326];
// под карточкой — одни и те же блоки (решение заказчика 30.09.2026): «ТОП товары недели» —
// Hot-товары [9451], шеврон — «Горячие предложения» [9455]; плитки без замка [решение 5];
// «ТОП поставщики недели» [9453] — первые три с флагом «ТОП», шеврон — «Поставщики»; без доступа
// в блоке карточка подписки (замок конкурента не переносим); «FAQ» — пункты FAQ приложения;
// - запрос от 2 символов — выдача поиска вместо карточек и блоков, `/home?q=` [9319].

/** Скелетоны карусели «ТОП товары» — её видимая часть. */
const HOT_SKELETONS = 3;

// Списки нижних блоков — отдельным чанком: строки поставщиков и Accordion (Base UI) не нужны
// первому экрану, а в стартовом бюджете §5.3 им места нет. Шапка блока видна сразу.
const blocks = () => import('./home-blocks.tsx');
const TopSuppliersList = lazy(() => blocks().then((m) => ({ default: m.TopSuppliersList })));
const FaqList = lazy(() => blocks().then((m) => ({ default: m.FaqList })));

export function HomePage() {
  const screen = useScreen('/home');
  const { tab } = screen;
  const boot = useBootstrap().data;
  const api = useApi();
  const navigate = useNavigate();
  const { selectTab } = useShell();
  const cards = useProductCards(tab);
  const tiles = useTiles(tab, boot?.catalog.tiles ?? []);

  const { search, results } = useCatalogSearch(
    screen.search.q,
    screen.search.source_search,
    screen.search.basket_search,
    (q, source_search, basket_search) => {
      void navigate({
        to: '/home',
        search: (prev) => ({ ...prev, q, source_search, basket_search }),
        replace: true,
      });
    },
    cards.card,
    cards.compact,
  );
  const access = boot !== undefined && hasAccessNow(boot.access);
  const noAccess = boot !== undefined && !access;

  const hot = useQuery({ ...hotProductsQuery(api), enabled: boot !== undefined });
  // Поставщики — только с доступом: без него сервер ответил бы 402, блок — карточка подписки.
  const top = useQuery({ ...topSuppliersQuery(api), enabled: access });
  const faq = useQuery({ ...faqQuery(api), enabled: boot !== undefined });
  const suppliersLocked = noAccess || isPaymentRequired(top.error);

  // Без доступа на экране «Оформить подписку»: чанк шторок — заранее, к нажатию он уже готов.
  useEffect(() => {
    if (suppliersLocked) preloadPaywall();
  }, [suppliersLocked]);

  const openPaywall = () => {
    // Шторка оплаты поверх экрана (§5.1, решение 11) — заменой записи, как все шторки: это
    // состояние экрана, не шаг истории.
    void navigate({
      to: '/home',
      search: (prev) => ({ ...prev, sheet: 'payment' }),
      replace: true,
    });
  };

  const hotItems = hot.data?.items;
  const topItems = top.data?.items;
  const faqItems = faq.data?.items;
  const homeBlocks: HomeBlocks = {
    // Пусто или ошибка — без блока: пустую карусель на скриншотах не показывают [уточнить].
    topProducts:
      hot.isError || hotItems?.length === 0
        ? undefined
        : {
            badge: { icon: 'star', label: HOME_TEXTS.topProducts.badge },
            title: HOME_TEXTS.topProducts.title,
            // Список — в текущем табе, «назад» — на главную. У конкурента на 9455 активен
            // «Каталог» [уточнить] (PLAN §19 п. 57).
            onOpenAll: () => void navigate({ to: '/$tab/hot', params: { tab } }),
            children: (
              <HotCarousel>
                {hotItems
                  ? hotItems.map(cards.compact)
                  : skeletons(HOT_SKELETONS, (key) => <ProductCardCompactSkeleton key={key} />)}
              </HotCarousel>
            ),
          },
    tiles,
    topSuppliers:
      // С доступом: пусто или сбой — без блока [уточнить]; пока грузится — скелетоны строк.
      !suppliersLocked && (top.isError || topItems?.length === 0)
        ? undefined
        : {
            badge: { icon: 'package', label: HOME_TEXTS.topSuppliers.badge },
            title: HOME_TEXTS.topSuppliers.title,
            muted: suppliersLocked,
            onOpenAll: () => void navigate({ to: '/$tab/suppliers', params: { tab } }),
            children: suppliersLocked ? (
              <SubscribeCard
                title={SUPPLIERS_TEXTS.locked.title}
                action={SUPPLIERS_TEXTS.locked.action}
                onSubscribe={openPaywall}
              >
                {SUPPLIERS_TEXTS.locked.text}
              </SubscribeCard>
            ) : (
              <Suspense fallback={null}>
                <TopSuppliersList suppliers={topItems} tab={tab} />
              </Suspense>
            ),
          },
    // FAQ — внизу экрана: пока грузится, пустой или не загрузился — без блока.
    faq:
      faqItems === undefined || faqItems.length === 0
        ? undefined
        : {
            badge: { label: HOME_TEXTS.faq.badge },
            title: HOME_TEXTS.faq.title,
            children: (
              <Suspense fallback={null}>
                <FaqList items={faqItems} />
              </Suspense>
            ),
          },
  };

  let content: HomeContent | undefined;
  if (results !== undefined) {
    content = results;
  } else if (boot !== undefined && access) {
    content = {
      mode: 'access',
      info: {
        badge: HOME_TEXTS.info.badge,
        title: HOME_TEXTS.info.title,
        children: HOME_TEXTS.info.text,
      },
      ...homeBlocks,
    };
  } else if (boot !== undefined) {
    content = {
      mode: 'no-access',
      subscribe: {
        title: HOME_TEXTS.subscribe.title,
        children: HOME_TEXTS.subscribe.text,
        action: HOME_TEXTS.subscribe.action,
        onSubscribe: openPaywall,
      },
      ...homeBlocks,
    };
  }

  return (
    <HomeScreen
      ref={screen.scrollRef}
      header={{
        favoritesCount: boot?.favorites.total ?? 0,
        favoritesLabel: HOME_TEXTS.favoritesLabel,
        onFavoritesClick: () => selectTab('favorites'),
        search,
      }}
      content={content}
    />
  );
}
