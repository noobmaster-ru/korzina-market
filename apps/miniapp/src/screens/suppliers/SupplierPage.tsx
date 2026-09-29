import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { SupplierScreen } from '@tema/ui/screens';
import { useEffect } from 'react';
import { hasAccessNow, isPaymentRequired } from '../../api/access.ts';
import { useBootstrap } from '../../api/bootstrap.ts';
import { useApi } from '../../api/catalog.ts';
import { supplierProductsQuery, supplierQuery } from '../../api/suppliers.ts';
import { useProductCards } from '../../catalog/product-cards.tsx';
import { productGridContent } from '../../catalog/product-grid.tsx';
import { useSupplierFavorites } from '../../favorites/favorites.ts';
import type { Sheet } from '../../navigation/search.ts';
import { preloadPaywall } from '../../shell/Paywall.tsx';
import { useScreen } from '../../shell/screen-context.tsx';
import { useShell } from '../../shell/shell-context.ts';
import { SupplierContacts } from '../../suppliers/SupplierContacts.tsx';
import { BACK_LABEL, STATE_TEXTS, SUPPLIERS_TEXTS } from '../../texts.ts';
import { errorText } from '../../ui/error-text.ts';
import { photoSources } from '../../ui/Picture.tsx';

// Страница поставщика (PLAN §2.2, этап 3.5) [9317]: шапка (пилюля «Назад», портрет, имя,
// описание), [Контакты поставщика] [Избранное] и ассортимент — сетка товаров, новые сначала,
// сортировки в UI нет (§6.2). Открывается из списка поставщиков и «Ассортиментом поставщика» со
// страницы товара, в стеке таба: `/$tab/s/$supplierId` (§5.1). Контакты — шторка [9303]
// `?sheet=contacts`. Закрыто доступом (решение 5): без доступа (по данным старта или по ответу
// 402) вместо страницы — «Назад» и карточка подписки, её кнопка открывает шторку оплаты. Действия
// (контакты, избранное) при ответе 402 открывают шторку оплаты сразу.

export function SupplierPage() {
  const screen = useScreen('/$tab/s/$supplierId');
  const { tab, active } = screen;
  const { supplierId } = screen.params;
  const api = useApi();
  const navigate = useNavigate();
  const { back, openPaywall } = useShell();
  const boot = useBootstrap().data;
  // Доступа точно нет — по данным старта: страницу не запрашиваем. Запросы — после данных старта
  // (API-клиент и так сначала делает bootstrap); доступ кончился уже после старта — решает
  // сервер (402).
  const noAccess = boot !== undefined && !hasAccessNow(boot.access);
  const cards = useProductCards(tab);
  const favorites = useSupplierFavorites();
  const allowed = boot !== undefined && !noAccess;
  const header = useQuery({ ...supplierQuery(api, supplierId), enabled: allowed });
  const products = useInfiniteQuery({
    ...supplierProductsQuery(api, supplierId),
    enabled: allowed,
  });
  const locked = noAccess || isPaymentRequired(header.error) || isPaymentRequired(products.error);
  // Карточка подписки на экране: чанк шторок — заранее, к нажатию шторка оплаты уже готова.
  useEffect(() => {
    if (locked) preloadPaywall();
  }, [locked]);
  const data = header.data;
  const grid = productGridContent(products, cards.card, {
    empty: STATE_TEXTS.supplierProductsEmpty,
    notFound: STATE_TEXTS.supplierNotFound,
  });

  // Шторка — состояние экрана в `?sheet=`, заменой записи (§5.1). Шторки скрытого таба закрыты.
  const sheet = active ? screen.search.sheet : undefined;
  const setSheet = (next: Sheet | undefined) => {
    void navigate({
      to: '/$tab/s/$supplierId',
      params: { tab, supplierId },
      search: (prev) => ({ ...prev, sheet: next }),
      replace: true,
    });
  };

  const stateText =
    header.isError && !data ? errorText(header.error, STATE_TEXTS.supplierNotFound) : undefined;

  return (
    <>
      <SupplierScreen
        ref={screen.scrollRef}
        supplier={
          data && {
            name: data.name,
            description: data.description ?? undefined,
            avatarSrc: data.avatar ? photoSources(data.avatar) : null,
            // Портрет `supplier-hero`: высота 68, ширина по пропорциям фото (§5.4).
            avatarAspectRatio: data.avatar ? data.avatar.width / data.avatar.height : undefined,
          }
        }
        backLabel={BACK_LABEL}
        onBack={back}
        contacts={{
          label: SUPPLIERS_TEXTS.contacts,
          // Без доступа кнопки нет (карточка подписки); кончился после старта — ответ 402.
          onClick: () => setSheet('contacts'),
        }}
        favorite={{
          label: SUPPLIERS_TEXTS.favorite,
          pressed: favorites.isFavorite(supplierId),
          onClick: () => favorites.toggle(supplierId),
        }}
        productsStateText={grid.stateText}
        footer={grid.footer}
        busy={grid.busy}
        stateText={stateText}
        locked={
          locked
            ? {
                title: SUPPLIERS_TEXTS.locked.title,
                children: SUPPLIERS_TEXTS.locked.text,
                action: SUPPLIERS_TEXTS.locked.action,
                onSubscribe: openPaywall,
              }
            : undefined
        }
      >
        {grid.results}
      </SupplierScreen>
      <SupplierContacts
        supplierId={supplierId}
        supplierName={data?.name}
        open={sheet === 'contacts'}
        onClose={() => setSheet(undefined)}
        onPaymentRequired={() => setSheet('payment')}
      />
    </>
  );
}
