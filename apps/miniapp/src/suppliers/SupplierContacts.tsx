import { useQuery } from '@tanstack/react-query';
import { Suspense, useEffect, useLayoutEffect, useRef } from 'react';
import { isPaymentRequired } from '../api/access.ts';
import { useApi } from '../api/catalog.ts';
import { supplierContactsQuery } from '../api/suppliers.ts';
import { openContact } from '../platform/index.ts';
import { CONTACTS_TEXTS, STATE_TEXTS } from '../texts.ts';
import { errorText } from '../ui/error-text.ts';
import { SupplierContactsSheet } from '../ui/sheets.tsx';

// Шторка «Контакты поставщика» [9303] — со страницы товара и со страницы поставщика (§2.2):
// `?sheet=contacts` экрана. Контакты запрашиваются при открытии (POST, §6.2) и открываются через
// модуль platform (`openContact`, §5.2) синхронно в обработчике тапа.

export interface SupplierContactsProps {
  /** Поставщик; пока неизвестен (товар грузится) — запроса нет. */
  supplierId: string | undefined;
  /** Подзаголовок шторки [9303]. */
  supplierName: string | undefined;
  /** Шторка открыта: `?sheet=contacts` у видимого экрана (шторки скрытого таба закрыты). */
  open: boolean;
  onClose: () => void;
  /** Сервер ответил 402 — доступ кончился: вместо контактов шторка оплаты (правило paywall 5). */
  onPaymentRequired: () => void;
}

export function SupplierContacts({
  supplierId,
  supplierName,
  open,
  onClose,
  onPaymentRequired,
}: SupplierContactsProps) {
  const api = useApi();
  const contacts = useQuery({
    ...supplierContactsQuery(api, supplierId ?? ''),
    enabled: open && supplierId !== undefined,
  });
  // Навигация — по смене ответа, а не на каждый рендер: пока роутер не сменил адрес, экран
  // перерисовывается и повторял бы переход без конца.
  const paymentRequired = isPaymentRequired(contacts.error);
  const latest = useRef(onPaymentRequired);
  useLayoutEffect(() => {
    latest.current = onPaymentRequired;
  });
  useEffect(() => {
    if (paymentRequired && open) latest.current();
  }, [paymentRequired, open]);

  const list = contacts.data?.contacts ?? [];
  const stateText = contacts.isError
    ? errorText(contacts.error)
    : contacts.isSuccess && list.length === 0
      ? STATE_TEXTS.contactsEmpty
      : undefined;

  return (
    <Suspense fallback={null}>
      <SupplierContactsSheet
        // Открывается с ответом: высота шторки — по контактам, без прыжка после загрузки.
        open={open && (contacts.isSuccess || (contacts.isError && !paymentRequired))}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
        title={CONTACTS_TEXTS.title}
        supplierName={supplierName}
        contacts={list.map((contact) => ({
          type: contact.type,
          // Подпись — тип контакта: «telegram» [9303], «max» [9468] (TEXTS.md «Тип контакта»).
          label: contact.type,
          value: contact.value,
        }))}
        // Синхронно в обработчике тапа: Android не откроет ссылку позже (§5.2).
        onOpenContact={(type, value) => void openContact(type, value)}
        stateText={stateText}
      />
    </Suspense>
  );
}
