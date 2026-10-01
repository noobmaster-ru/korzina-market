import type { PaymentMethod, PaymentRequiredResponse, Paywall } from '@tema/contracts';
import { type Database, missingConsents } from '@tema/db';

// Данные шторки оплаты [решение 11]: в bootstrap (кнопка «Оформить подписку», 9326) и в ответе
// 402 маршрутов с `requiresAccess` (§6.2, правило paywall 5). Тариф — `plans` (§8.1), способы
// оплаты — флаги `app_settings` (§8.2), работают без релиза.

/**
 * Тариф, включённые в Mini App способы оплаты и нужна ли форма email (§8.3 п. 1).
 * Действующий тариф ровно один (уникальный индекс `plans_single_active_idx`); без него — ошибка
 * конфигурации (500): админка не должна давать выключить последний тариф.
 */
export async function loadPaywall(db: Database, userId: string): Promise<Paywall> {
  const row = await db
    .selectFrom('plans')
    .innerJoin('app_settings', (join) => join.onTrue())
    .select((eb) => [
      'plans.title',
      'plans.period_label',
      'plans.price_rub',
      'plans.price_xtr',
      'plans.period_days',
      'plans.trial_days',
      'app_settings.yookassa_enabled_in_miniapp',
      eb.selectFrom('users').select('users.email').where('users.id', '=', userId).as('email'),
    ])
    .where('plans.is_active', '=', true)
    .executeTakeFirst();
  if (row === undefined) {
    throw new Error('Нет действующего тарифа (plans.is_active) или строки app_settings');
  }

  const methods: PaymentMethod[] = [];
  if (row.yookassa_enabled_in_miniapp) methods.push('yookassa');
  // Решение заказчика 01.10.2026 (PLAN §19 п. 60): только карта, даже при старом флаге БД.

  return {
    plan: {
      title: row.title,
      period_label: row.period_label,
      price_rub: row.price_rub,
      price_xtr: row.price_xtr,
      period_days: row.period_days,
      trial_days: row.trial_days,
    },
    methods,
    // Нет email для чека или согласия на действующую версию документа (§8.3 п. 1).
    email_form_required: row.email === null || (await missingConsents(db, userId)).length > 0,
  };
}

/** Тело ответа 402 (`paymentRequiredResponseSchema`). */
export function paymentRequiredBody(paywall: Paywall): PaymentRequiredResponse {
  return {
    error: { code: 'payment_required', message: 'Нужен активный доступ' },
    paywall,
  };
}
