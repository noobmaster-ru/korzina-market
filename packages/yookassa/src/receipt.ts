import type { YooReceipt } from './client.ts';
import { kopecksToValue } from './money.ts';

// Чек 54-ФЗ для «Чеков от ЮKassa» (PLAN §8.3 п. 2, §19 п. 2): покупатель — email, одна позиция —
// услуга «подписка». Параметры зависят от продавца и налогового режима, их задаёт конфиг:
// staging и прод — `YOOKASSA_VAT_CODE=8` в infra/deploy/<env>.env (ИП на УСН с НДС 7 %). Без
// конфига — «без НДС», услуга, полный расчёт; `payment_mode` [уточнить, этап 7.5].

export interface ReceiptSettings {
  /** `vat_code`: 1 — без НДС (по умолчанию), 8 — НДС 7 % (staging и прод). */
  readonly vatCode: number;
  /** `payment_subject`: `service` — услуга. */
  readonly paymentSubject: string;
  /** `payment_mode`: `full_payment` — полный расчёт. */
  readonly paymentMode: string;
}

export const DEFAULT_RECEIPT_SETTINGS: ReceiptSettings = {
  vatCode: 1,
  paymentSubject: 'service',
  paymentMode: 'full_payment',
};

/** Название позиции в чеке — не длиннее 128 символов (ограничение ЮKassa). */
const ITEM_DESCRIPTION_MAX = 128;

export function buildReceipt(
  input: { readonly email: string; readonly description: string; readonly amountKopecks: number },
  settings: ReceiptSettings,
): YooReceipt {
  return {
    customer: { email: input.email },
    items: [
      {
        description: input.description.slice(0, ITEM_DESCRIPTION_MAX),
        quantity: '1.00',
        amount: { value: kopecksToValue(input.amountKopecks), currency: 'RUB' },
        vat_code: settings.vatCode,
        payment_subject: settings.paymentSubject,
        payment_mode: settings.paymentMode,
      },
    ],
  };
}
