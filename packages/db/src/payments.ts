import type { Database } from './client.ts';

// Запись о платеже у провайдера (PLAN §8.3 п. 2): строку `payments` коммитят до запроса
// (`creating`), ответ провайдера записывают после. Ответ API и вебхук могут прийти в любом
// порядке (§18 п. 5), поэтому ответ пишется только поверх `creating`: исход, который уже
// применил `applyPayment` (worker), он не затирает. Лежит в @tema/db: платежи создают и API
// (редиректор `/pay`), и worker (ссылка в боте, автосписания).

export interface CreatedAtProvider {
  readonly providerPaymentId: string;
  /** ЮKassa — `confirmation_url`; автосписание — `null`. */
  readonly confirmationUrl: string | null;
  /** Ответ провайдера как есть — в `payments.raw`. */
  readonly raw: unknown;
}

/** `creating` → `pending` с id провайдера и ссылкой; `false` — исход уже записан раньше. */
export async function markPaymentCreated(
  db: Database,
  paymentId: string,
  created: CreatedAtProvider,
): Promise<boolean> {
  const result = await db
    .updateTable('payments')
    .set({
      status: 'pending',
      provider_payment_id: created.providerPaymentId,
      confirmation_url: created.confirmationUrl,
      raw: JSON.stringify(created.raw ?? null),
    })
    .where('id', '=', paymentId)
    .where('status', '=', 'creating')
    .executeTakeFirst();
  return result.numUpdatedRows > 0n;
}
