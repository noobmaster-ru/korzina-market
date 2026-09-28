import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ProductGallery, ProductGallerySkeleton } from '@tema/ui';
import { ProductScreen } from '@tema/ui/screens';
import { hasAccessNow } from '../../api/access.ts';
import { useBootstrap } from '../../api/bootstrap.ts';
import { productQuery, useApi } from '../../api/catalog.ts';
import { usePrice } from '../../catalog/product-cards.tsx';
import { useProductFavorites } from '../../favorites/favorites.ts';
import type { Sheet } from '../../navigation/search.ts';
import { useScreen } from '../../shell/screen-context.tsx';
import { useShell } from '../../shell/shell-context.ts';
import { SupplierContacts } from '../../suppliers/SupplierContacts.tsx';
import { BACK_LABEL, PRODUCT_TEXTS, STATE_TEXTS } from '../../texts.ts';
import { errorText } from '../../ui/error-text.ts';
import { photoSources } from '../../ui/Picture.tsx';

// Товар (PLAN §2.2, этап 3.4) [9301; прокручено — 9302]: шапка с сердцем, галерея (Embla — только
// в этом чанке, §5.3), цена, описание, поставщик. «Контакты поставщика» — шторка [9303]
// `?sheet=contacts` (suppliers/SupplierContacts.tsx). Без доступа контакты и ассортимент закрыты
// (решение 5): вместо них — шторка оплаты `?sheet=payment` (сама шторка — этап 3.8).
// «Ассортимент поставщика» ведёт на страницу поставщика [9317] (§2.2: по умолчанию — да).

export function ProductPage() {
  const screen = useScreen('/$tab/p/$productId');
  const { tab, active } = screen;
  const { productId } = screen.params;
  const api = useApi();
  const navigate = useNavigate();
  const { back } = useShell();
  const boot = useBootstrap().data;
  const price = usePrice();
  const favorites = useProductFavorites();
  const product = useQuery(productQuery(api, productId));
  const data = product.data;
  const access = boot !== undefined && hasAccessNow(boot.access);

  // Шторка — состояние экрана в `?sheet=`, заменой записи (§5.1). Шторки скрытого таба закрыты.
  const sheet = active ? screen.search.sheet : undefined;
  const setSheet = (next: Sheet | undefined) => {
    void navigate({
      to: '/$tab/p/$productId',
      params: { tab, productId },
      search: (prev) => ({ ...prev, sheet: next }),
      replace: true,
    });
  };

  return (
    <>
      <ProductScreen
        ref={screen.scrollRef}
        title={data?.title ?? ''}
        backLabel={BACK_LABEL}
        onBack={back}
        favorite={{
          pressed: favorites.isFavorite(productId),
          'aria-label': PRODUCT_TEXTS.favorite,
          onClick: () => favorites.toggle(productId),
        }}
        gallery={
          data ? (
            <ProductGallery photos={data.images.map(photoSources)} alt={data.title} />
          ) : (
            <ProductGallerySkeleton />
          )
        }
        price={data ? price(data.price) : undefined}
        // Старая цена — везде, где есть `old_price` (§19 п. 32) [ждём скрин].
        oldPrice={data?.old_price == null ? undefined : price(data.old_price)}
        description={
          data?.description
            ? { label: PRODUCT_TEXTS.description, text: data.description }
            : undefined
        }
        supplier={
          data
            ? {
                label: PRODUCT_TEXTS.supplier,
                name: data.supplier.name,
                contactsLabel: PRODUCT_TEXTS.contacts,
                assortmentLabel: PRODUCT_TEXTS.assortment,
                onContacts: () => setSheet(access ? 'contacts' : 'payment'),
                onAssortment: () =>
                  access
                    ? void navigate({
                        to: '/$tab/s/$supplierId',
                        params: { tab, supplierId: data.supplier.id },
                      })
                    : setSheet('payment'),
              }
            : undefined
        }
        stateText={
          product.isError && !data
            ? errorText(product.error, STATE_TEXTS.productNotFound)
            : undefined
        }
      />
      <SupplierContacts
        supplierId={data?.supplier.id}
        supplierName={data?.supplier.name}
        open={sheet === 'contacts'}
        onClose={() => setSheet(undefined)}
        // Доступ кончился, а данные старта ещё старые: сервер ответил 402 (правило paywall 5).
        onPaymentRequired={() => setSheet('payment')}
      />
    </>
  );
}
