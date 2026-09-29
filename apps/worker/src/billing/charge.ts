import { markPaymentCreated } from '@tema/db';
import type { RemotePayment } from '@tema/platform';
import { YooKassaError } from '@tema/yookassa';
import { lockUserAccess } from '../access/sources.ts';
import { applyPayment, renewalDeclined } from './apply-payment.ts';
import type { YooKassaWorkerContext } from './yookassa.ts';

// billing.charge_due (PLAN §8.3 «Автопродление», §10; этап 5.3): раз в 10 минут, одна задача за
// раз — подписки ЮKassa с автопродлением и `next_charge_at <= now`. Для каждой:
// 1. строка платежа `renewal` (`creating`) коммитится до запроса (§8.3 п. 2), ключ
//    `renew-<подписка>-<период>-<попытка>`: попытка растёт только после отказа, повтор задачи —
//    тот же платёж;
// 2. запрос в ЮKassa — в транзакции под блокировкой строки `users`, прямо после проверки
//    способа оплаты и отказа от автосписаний (376-ФЗ): «Отменить подписку», принятая в эту
//    минуту, дождётся конца запроса или отменит его;
// 3. исход — applyPayment: успех — следующий период, отказ — повторы D+1/3/5 или стоп (B8).
// Упали между запросом и записью ответа — строку найдёт сверка по `metadata.payment_row_id`.

/** Подписок за один запуск; остальные — через 10 минут. */
export const CHARGE_BATCH = 100;

export interface ChargeResult {
  readonly due: number;
  readonly charged: number;
  readonly skipped: number;
  readonly failed: number;
}

type Prepared = {
  readonly paymentId: string;
  readonly userId: string;
  readonly subscriptionId: string;
  readonly idempotenceKey: string;
  readonly amount: number;
  readonly periodNo: number;
  readonly methodId: string;
  readonly email: string | null;
  readonly title: string;
};

/** Шаг 1: проверки и строка платежа; `null` — списывать сейчас не нужно. */
async function prepare(
  ctx: YooKassaWorkerContext,
  subscriptionId: string,
): Promise<Prepared | null> {
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx): Promise<Prepared | null> => {
    const owner = await trx
      .selectFrom('subscriptions')
      .select('user_id')
      .where('id', '=', subscriptionId)
      .executeTakeFirst();
    if (owner === undefined) return null;
    await lockUserAccess(trx, owner.user_id, now);
    const sub = await trx
      .selectFrom('subscriptions')
      .selectAll()
      .where('id', '=', subscriptionId)
      .forUpdate()
      .executeTakeFirstOrThrow();
    if (
      sub.provider !== 'yookassa' ||
      !sub.auto_renew ||
      sub.status === 'expired' ||
      sub.next_charge_at === null ||
      sub.next_charge_at.getTime() > now.getTime() ||
      sub.payment_method_id === null
    ) {
      return null;
    }
    const method = await trx
      .selectFrom('payment_methods')
      .select(['id', 'provider_pm_id', 'status'])
      .where('id', '=', sub.payment_method_id)
      .executeTakeFirstOrThrow();
    if (method.status !== 'active') {
      // Отказ от автосписаний (376-ФЗ) или жёсткий отказ банка: списывать нельзя.
      await trx
        .updateTable('subscriptions')
        .set({ auto_renew: false, next_charge_at: null })
        .where('id', '=', sub.id)
        .execute();
      ctx.logger.warn(
        { subscriptionId },
        'charge_due: способ оплаты не действует — автопродление выключено',
      );
      return null;
    }
    const periodNo = sub.period_no + 1;
    const idempotenceKey = `renew-${sub.id}-${periodNo}-${sub.dunning_attempt}`;
    await trx
      .insertInto('payments')
      .values({
        user_id: sub.user_id,
        subscription_id: sub.id,
        provider: 'yookassa',
        kind: 'renewal',
        amount: sub.price_amount,
        currency: 'RUB',
        status: 'creating',
        idempotence_key: idempotenceKey,
        period_no: periodNo,
        payment_method_id: method.id,
      })
      .onConflict((oc) => oc.column('idempotence_key').doNothing())
      .execute();
    const row = await trx
      .selectFrom('payments')
      .select(['id', 'status'])
      .where('idempotence_key', '=', idempotenceKey)
      .executeTakeFirstOrThrow();
    // Платёж этой попытки уже создан — ждём его исхода (вебхук, сверка).
    if (row.status !== 'creating') return null;
    const [user, plan] = await Promise.all([
      trx
        .selectFrom('users')
        .select('email')
        .where('id', '=', sub.user_id)
        .executeTakeFirstOrThrow(),
      trx
        .selectFrom('plans')
        .select('title')
        .where('id', '=', sub.plan_id)
        .executeTakeFirstOrThrow(),
    ]);
    return {
      paymentId: row.id,
      userId: sub.user_id,
      subscriptionId: sub.id,
      idempotenceKey,
      amount: sub.price_amount,
      periodNo,
      methodId: method.id,
      email: user.email,
      title: plan.title,
    };
  });
}

export type ChargeOutcome =
  | { readonly status: 'skipped' }
  | { readonly status: 'revoked'; readonly paymentId: string }
  | {
      readonly status: 'charged';
      readonly paymentId: string;
      readonly remote: RemotePayment['status'];
    }
  | { readonly status: 'rejected'; readonly paymentId: string; readonly code: string };

/** Автосписание одной подписки. Временная ошибка ЮKassa — исключение (строка ждёт повтора). */
export async function chargeSubscription(
  ctx: YooKassaWorkerContext,
  subscriptionId: string,
): Promise<ChargeOutcome> {
  const prepared = await prepare(ctx, subscriptionId);
  if (prepared === null) return { status: 'skipped' };
  const now = ctx.now();
  const result = await ctx.db.transaction().execute(async (trx) => {
    await lockUserAccess(trx, prepared.userId, now);
    const [method, sub] = await Promise.all([
      trx
        .selectFrom('payment_methods')
        .select(['provider_pm_id', 'status'])
        .where('id', '=', prepared.methodId)
        .executeTakeFirstOrThrow(),
      trx
        .selectFrom('subscriptions')
        .select('auto_renew')
        .where('id', '=', prepared.subscriptionId)
        .executeTakeFirstOrThrow(),
    ]);
    if (method.status !== 'active' || !sub.auto_renew) {
      await trx
        .updateTable('payments')
        .set({
          status: 'canceled',
          cancellation_party: 'merchant',
          cancellation_reason: 'autopay_revoked',
          processed_at: now,
        })
        .where('id', '=', prepared.paymentId)
        .where('status', '=', 'creating')
        .execute();
      return { status: 'revoked' as const };
    }
    try {
      const created = await ctx.provider.createPayment({
        amount: { amount: prepared.amount, currency: 'RUB' },
        idempotenceKey: prepared.idempotenceKey,
        description: prepared.title,
        metadata: {
          paymentRowId: prepared.paymentId,
          subscriptionId: prepared.subscriptionId,
          kind: 'renewal',
          periodNo: prepared.periodNo,
        },
        savePaymentMethod: false,
        paymentMethodId: method.provider_pm_id,
        ...(prepared.email === null ? {} : { receiptEmail: prepared.email }),
      });
      await markPaymentCreated(trx, prepared.paymentId, {
        providerPaymentId: created.payment.providerPaymentId,
        confirmationUrl: null,
        raw: created.payment.raw,
      });
      return { status: 'created' as const, payment: created.payment };
    } catch (error) {
      if (!(error instanceof YooKassaError) || error.retriable) throw error;
      // Запрос отклонён (4xx): как отказ банка — повторы по расписанию, потом стоп.
      const reason = `create_failed: ${error.code}`.slice(0, 200);
      await trx
        .updateTable('payments')
        .set({
          status: 'canceled',
          cancellation_party: 'merchant',
          cancellation_reason: reason,
          processed_at: now,
        })
        .where('id', '=', prepared.paymentId)
        .execute();
      await renewalDeclined(ctx, trx, {
        paymentId: prepared.paymentId,
        userId: prepared.userId,
        subscriptionId: prepared.subscriptionId,
        reason: null,
        now,
      });
      ctx.logger.error(
        { err: error, paymentId: prepared.paymentId },
        'charge_due: ЮKassa отклонила автосписание',
      );
      return { status: 'rejected' as const, code: error.code };
    }
  });
  if (result.status === 'revoked') return { status: 'revoked', paymentId: prepared.paymentId };
  if (result.status === 'rejected') {
    return { status: 'rejected', paymentId: prepared.paymentId, code: result.code };
  }
  // Автосписание обычно отвечает сразу: успех — следующий период, отказ — повторы или стоп.
  if (result.payment.status !== 'pending') {
    await applyPayment(ctx, result.payment);
  }
  return { status: 'charged', paymentId: prepared.paymentId, remote: result.payment.status };
}

/** Все подписки к списанию; ошибка одной не мешает остальным. */
export async function runChargeDue(ctx: YooKassaWorkerContext): Promise<ChargeResult> {
  const now = ctx.now();
  const due = await ctx.db
    .selectFrom('subscriptions')
    .select('id')
    .where('provider', '=', 'yookassa')
    .where('status', 'in', ['active', 'past_due'])
    .where('auto_renew', '=', true)
    .where('next_charge_at', '<=', now)
    .orderBy('next_charge_at')
    .limit(CHARGE_BATCH)
    .execute();
  let charged = 0;
  let skipped = 0;
  let failed = 0;
  for (const { id } of due) {
    try {
      const outcome = await chargeSubscription(ctx, id);
      if (outcome.status === 'charged') charged += 1;
      else skipped += 1;
    } catch (error) {
      failed += 1;
      ctx.logger.warn(
        { err: error, subscriptionId: id },
        'charge_due: списание не выполнено — повтор в следующий запуск',
      );
    }
  }
  return { due: due.length, charged, skipped, failed };
}
