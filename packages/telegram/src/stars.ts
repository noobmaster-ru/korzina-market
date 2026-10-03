import { randomBytes } from 'node:crypto';
import type { PaymentProvider } from '@tema/platform';
import { type Api, GrammyError } from 'grammy';

// Telegram Stars (PLAN §8.4; этап 5.4): платёжный адаптер в packages/telegram — реализация
// `PaymentProvider` (@tema/platform, §4.1). Доменная логика подписок общая с ЮKassa.
// - Счёт-подписка: `createInvoiceLink` с `subscription_period` 30 дней, `provider_token` пустой,
//   валюта XTR, одна позиция — цена тарифа (§8.4 п. 1). Ссылку открывают `invoice.openUrl` в
//   Mini App и url-кнопка в боте.
// - payload `sub:<users.id>:<нонс>`: по нему бот проверяет pre_checkout, worker находит оплату
//   и продления (`subscriptions.invoice_payload`).
// - Возврат — `refundStarPayment`, отмена автопродления — `editUserStarSubscription`. Возврат
//   подписку не отменяет, поэтому при возврате вызываются оба (§8.4 п. 5).
// - Отказ Bot API (4xx, кроме 429) — `StarsRejectedError`: повтор не поможет, разбирает человек.
//   Сеть, 5xx и 429 после повторов auto-retry — исключение как есть: задачу повторит pg-boss.

/**
 * Описание счёта — его показывает Telegram в окне оплаты (заглушка до текста заказчика,
 * TEXTS.md). Название и подпись цены — название тарифа («Подписка Корзина»).
 */
export const STARS_INVOICE_DESCRIPTION =
  'Доступ к каталогу поставщиков на 30 дней. Подписка продлевается автоматически, отменить продление можно в Telegram или в «Настройках» приложения.';

/** Период подписки Stars — всегда 30 дней (Bot API: `subscription_period = 2592000`). */
export const STARS_SUBSCRIPTION_PERIOD_S = 30 * 24 * 60 * 60;

const PAYLOAD =
  /^sub:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):([0-9a-f]{16})$/;

/** payload счёта: `sub:<users.id>:<нонс 64 бита>` — до 128 байт у Telegram. */
export function starsPayload(userId: string, nonce = randomBytes(8).toString('hex')): string {
  return `sub:${userId}:${nonce}`;
}

/** Пользователь из payload; `null` — не наш счёт. */
export function parseStarsPayload(payload: string): { readonly userId: string } | null {
  const match = PAYLOAD.exec(payload);
  return match === null ? null : { userId: match[1] ?? '' };
}

export interface StarsInvoice {
  /** Название — 1–32 символа (Bot API). */
  readonly title: string;
  /** Описание — 1–255 символов. */
  readonly description: string;
  /** Подпись позиции цены. */
  readonly label: string;
  readonly priceXtr: number;
}

/** Ссылка на счёт-подписку Stars для пользователя; payload — для сверки в тестах и логах. */
export async function createStarsInvoiceLink(
  api: Api,
  userId: string,
  invoice: StarsInvoice,
): Promise<{ readonly url: string; readonly payload: string }> {
  const payload = starsPayload(userId);
  const url = await api.createInvoiceLink(
    invoice.title.slice(0, 32),
    invoice.description.slice(0, 255),
    payload,
    '',
    'XTR',
    [{ label: invoice.label, amount: invoice.priceXtr }],
    { subscription_period: STARS_SUBSCRIPTION_PERIOD_S },
  );
  return { url, payload };
}

/** Окончательный отказ Bot API по Stars (4xx, кроме 429): повтор задачи не поможет. */
export class StarsRejectedError extends Error {
  override readonly name = 'StarsRejectedError';
  readonly method: string;
  /** `description` Bot API, например «Bad Request: CHARGE_NOT_FOUND». */
  readonly code: string;

  constructor(method: string, code: string) {
    super(`Stars: ${method} отклонён — ${code}`);
    this.method = method;
    this.code = code;
  }
}

function rejected(method: string, error: unknown): unknown {
  if (
    error instanceof GrammyError &&
    error.error_code >= 400 &&
    error.error_code < 500 &&
    error.error_code !== 429
  ) {
    return new StarsRejectedError(method, error.description);
  }
  return error;
}

/** Платёж уже возвращён — повтор задачи после сбоя между возвратом и записью в БД. */
function alreadyRefunded(error: unknown): boolean {
  return error instanceof GrammyError && error.description.includes('CHARGE_ALREADY_REFUNDED');
}

/**
 * Stars как `PaymentProvider`. Создать платёж со стороны бота нельзя — пользователь платит
 * счёт сам (`createStarsInvoiceLink`), поэтому `createPayment` и `getPayment` недоступны:
 * исход приходит апдейтом `successful_payment`, сверка — `getStarTransactions`.
 */
export function starsProvider(api: Api): PaymentProvider {
  const unsupported = (method: string) => () =>
    Promise.reject(new Error(`Stars: ${method} недоступен — оплату присылает Telegram`));
  return {
    id: 'stars',
    createPayment: unsupported('createPayment'),
    getPayment: unsupported('getPayment'),
    async refund(input) {
      if (input.payerExternalId === undefined)
        throw new Error('Stars: возврату нужен id пользователя');
      try {
        await api.refundStarPayment(input.payerExternalId, input.providerPaymentId);
      } catch (error) {
        if (!alreadyRefunded(error)) throw rejected('refundStarPayment', error);
      }
      // Возврат Stars синхронный и всегда полный; у возврата нет своего id — id платежа
      // (он же id исходящей транзакции в getStarTransactions).
      return { providerRefundId: input.providerPaymentId, status: 'succeeded' };
    },
    async cancelAutoRenew(input) {
      if (input.payerExternalId === undefined)
        throw new Error('Stars: отмене нужен id пользователя');
      try {
        await api.editUserStarSubscription(input.payerExternalId, input.providerRef, true);
      } catch (error) {
        throw rejected('editUserStarSubscription', error);
      }
    },
  };
}
