import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ProductGallery, ProductGallerySkeleton } from '@tema/ui';
import { ProductScreen } from '@tema/ui/screens';
import { Suspense, useEffect, useLayoutEffect, useRef } from 'react';
import { hasAccessNow, isPaymentRequired } from '../../api/access.ts';
import { useBootstrap } from '../../api/bootstrap.ts';
import { productQuery, useApi } from '../../api/catalog.ts';
import { supplierContactsQuery } from '../../api/suppliers.ts';
import { usePrice } from '../../catalog/product-cards.tsx';
import { useProductFavorites } from '../../favorites/product-favorites.ts';
import type { Sheet } from '../../navigation/search.ts';
import { openContact } from '../../platform/index.ts';
import { useScreen } from '../../shell/screen-context.tsx';
import { useShell } from '../../shell/shell-context.ts';
import { BACK_LABEL, CONTACTS_TEXTS, PRODUCT_TEXTS, STATE_TEXTS } from '../../texts.ts';
import { errorText } from '../../ui/error-text.ts';
import { photoSources } from '../../ui/Picture.tsx';
import { SupplierContactsSheet } from '../../ui/sheets.tsx';

// Товар (PLAN §2.2, этап 3.4) [9301; прокручено — 9302]: шапка с сердцем, галерея (Embla — только
// в этом чанке, §5.3), цена, описание, поставщик. «Контакты поставщика» — шторка [9303]
// `?sheet=contacts`: контакты запрашиваются при открытии (POST, §6.2) и открываются через модуль
// platform (`openContact`, §5.2) синхронно в обработчике тапа. Без доступа контакты и ассортимент
// закрыты (решение 5): вместо них — шторка оплаты `?sheet=payment` (сама шторка — этап 3.8).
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

  const supplierId = data?.supplier.id;
  const contacts = useQuery({
    ...supplierContactsQuery(api, supplierId ?? ''),
    enabled: sheet === 'contacts' && supplierId !== undefined,
  });
  // Доступ кончился, а данные старта ещё старые: сервер ответил 402 — шторка оплаты вместо
  // контактов (правило paywall 5). Навигация — по смене ответа, а не на каждый рендер: пока
  // роутер не сменил адрес, экран перерисовывается и повторял бы переход без конца.
  const paymentRequired = isPaymentRequired(contacts.error);
  const latestSetSheet = useRef(setSheet);
  useLayoutEffect(() => {
    latestSetSheet.current = setSheet;
  });
  useEffect(() => {
    if (paymentRequired && sheet === 'contacts') latestSetSheet.current('payment');
  }, [paymentRequired, sheet]);

  const contactsList = contacts.data?.contacts ?? [];
  const contactsState = contacts.isError
    ? errorText(contacts.error)
    : contacts.isSuccess && contactsList.length === 0
      ? STATE_TEXTS.contactsEmpty
      : undefined;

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
      <Suspense fallback={null}>
        <SupplierContactsSheet
          // Открывается с ответом: высота шторки — по контактам, без прыжка после загрузки.
          open={
            sheet === 'contacts' && (contacts.isSuccess || (contacts.isError && !paymentRequired))
          }
          onOpenChange={(open) => {
            if (!open) setSheet(undefined);
          }}
          title={CONTACTS_TEXTS.title}
          supplierName={data?.supplier.name}
          contacts={contactsList.map((contact) => ({
            type: contact.type,
            // Подпись — тип контакта, как «telegram» на 9303 (TEXTS.md «Тип контакта»).
            label: contact.type,
            value: contact.value,
          }))}
          // Синхронно в обработчике тапа: Android не откроет ссылку позже (§5.2).
          onOpenContact={(type, value) => void openContact(type, value)}
          stateText={contactsState}
        />
      </Suspense>
    </>
  );
}
