import type { Database, PgBossSender } from '@tema/db';
import { addDays, periodEndAfterRefund } from '@tema/domain';
import type { PaymentProvider } from '@tema/platform';
import { valueToKopecks, type YooKassaClient, YooKassaError } from '@tema/yookassa';
import { sql } from 'kysely';
import { z } from 'zod';
import { recomputeInTransaction } from '../access/recompute.ts';
import { lockUserAccess } from '../access/sources.ts';
import type { Logger } from '../logger.ts';

// Возвраты (PLAN §8.3 п. 8–9, §10; этап 5.2):
// - `billing.refund` — строка `refunds` (`pending`): дубль оплаты (applyPayment) или админка.
//   Отправляем провайдеру с ключом строки; прошёл сразу — `applyRefund`, иначе ждём
//   `refund.succeeded`. Ошибка запроса (4xx) — `canceled`, разбирает человек.
// - `applyRefund` — возврат прошёл: под блокировкой строки `users` (как оплата и канал) отметить
//   возврат, при полном возврате платежа — `refunded` и откат периода: конец подписки — к началу
//   оплаченного периода, автопродление выключено (§8.3 п. 9). Затем пересчёт доступа в той же
//   транзакции: доступа нет — B4 и удаление из канала (access.recompute). У дубля период не
//   продлевался — откатывать нечего.
// - `refund.succeeded` мимо нас (кабинет ЮKassa) — строка `external` и тот же `applyRefund`.
// Stars (`refundStarPayment`) — этап 5.4: такие строки ждут.

export interface RefundContext {
  readonly db: Database;
  readonly boss: PgBossSender;
  readonly logger: Logger;
  readonly now: () => Date;
  readonly provider: PaymentProvider;
  readonly client: Pick<YooKassaClient, 'getRefund'>;
}

export type ApplyRefundOutcome =
  | { readonly status: 'applied'; readonly rolledBack: boolean; readonly fullyRefunded: boolean }
  | { readonly status: 'unchanged' | 'not_found' };

/** Возврат прошёл (провайдер подтвердил): отметка, откат периода, пересчёт доступа. */
export async function applyRefund(
  ctx: RefundContext,
  refundId: string,
): Promise<ApplyRefundOutcome> {
  const now = ctx.now();
  return ctx.db.transaction().execute(async (trx): Promise<ApplyRefundOutcome> => {
    const owner = await trx
      .selectFrom('refunds')
      .innerJoin('payments', 'payments.id', 'refunds.payment_id')
      .select(['payments.user_id', 'payments.id as payment_id'])
      .where('refunds.id', '=', refundId)
      .executeTakeFirst();
    if (owner === undefined) return { status: 'not_found' };
    // Порядок блокировок, как у оплаты: users → payments → подписки.
    await lockUserAccess(trx, owner.user_id, now);
    const payment = await trx
      .selectFrom('payments')
      .selectAll()
      .where('id', '=', owner.payment_id)
      .forUpdate()
      .executeTakeFirstOrThrow();
    const refund = await trx
      .selectFrom('refunds')
      .selectAll()
      .where('id', '=', refundId)
      .forUpdate()
      .executeTakeFirstOrThrow();
    if (refund.status === 'succeeded') return { status: 'unchanged' };
    await trx
      .updateTable('refunds')
      .set({ status: 'succeeded' })
      .where('id', '=', refund.id)
      .execute();

    const refunded = await trx
      .selectFrom('refunds')
      .select(sql<string>`coalesce(sum(amount), 0)`.as('total'))
      .where('payment_id', '=', payment.id)
      .where('status', '=', 'succeeded')
      .executeTakeFirstOrThrow();
    const fullyRefunded = Number(refunded.total) >= payment.amount;
    let rolledBack = false;
    if (fullyRefunded && payment.status === 'succeeded') {
      await trx
        .updateTable('payments')
        .set({ status: 'refunded' })
        .where('id', '=', payment.id)
        .execute();
      if (
        payment.subscription_id !== null &&
        payment.period_start !== null &&
        payment.period_end !== null
      ) {
        const subscription = await trx
          .selectFrom('subscriptions')
          .selectAll()
          .where('id', '=', payment.subscription_id)
          .forUpdate()
          .executeTakeFirstOrThrow();
        const end = periodEndAfterRefund(
          subscription.current_period_end,
          payment.period_start,
          payment.period_end,
        );
        const ended = end.getTime() <= now.getTime();
        await trx
          .updateTable('subscriptions')
          .set({
            current_period_end: end,
            // Текущим снова считается прежний период.
            current_period_start: addDays(end, -subscription.period_days),
            auto_renew: false,
            next_charge_at: null,
            grace_until: null,
            ...(ended ? { status: 'expired', expired_at: now } : {}),
          })
          .where('id', '=', subscription.id)
          .execute();
        rolledBack = true;
      }
    }
    await recomputeInTransaction(ctx, trx, owner.user_id, now);
    ctx.logger.info(
      { refundId, paymentId: payment.id, fullyRefunded, rolledBack },
      'возврат: прошёл',
    );
    return { status: 'applied', rolledBack, fullyRefunded };
  });
}

// ─── billing.refund ─────────────────────────────────────────────────────────

const refundJobSchema = z.object({ refund_id: z.uuid() });

export type RefundJobOutcome =
  | { readonly status: 'succeeded' | 'pending' | 'canceled'; readonly refundId: string }
  | { readonly status: 'rejected'; readonly code: string }
  | {
      readonly status: 'skipped';
      readonly reason: 'not_found' | 'not_pending' | 'stars' | 'no_provider_payment';
    }
  | { readonly status: 'failed'; readonly reason: 'invalid_job' };

export async function runRefund(ctx: RefundContext, data: unknown): Promise<RefundJobOutcome> {
  const parsed = refundJobSchema.safeParse(data);
  if (!parsed.success) {
    ctx.logger.error({ issues: parsed.error.issues }, 'billing.refund: неверные данные');
    return { status: 'failed', reason: 'invalid_job' };
  }
  const refundId = parsed.data.refund_id;
  const row = await ctx.db
    .selectFrom('refunds')
    .innerJoin('payments', 'payments.id', 'refunds.payment_id')
    .innerJoin('users', 'users.id', 'payments.user_id')
    .select([
      'refunds.id',
      'refunds.status',
      'refunds.amount',
      'refunds.idempotence_key',
      'refunds.provider_refund_id',
      'payments.provider',
      'payments.provider_payment_id',
      'payments.currency',
      'users.email',
    ])
    .where('refunds.id', '=', refundId)
    .executeTakeFirst();
  if (row === undefined) return { status: 'skipped', reason: 'not_found' };
  if (row.status !== 'pending') return { status: 'skipped', reason: 'not_pending' };
  if (row.provider === 'stars') return { status: 'skipped', reason: 'stars' };
  if (row.provider_payment_id === null) {
    ctx.logger.error({ refundId }, 'billing.refund: у платежа нет id ЮKassa');
    return { status: 'skipped', reason: 'no_provider_payment' };
  }
  let result: Awaited<ReturnType<PaymentProvider['refund']>>;
  try {
    result = await ctx.provider.refund({
      providerPaymentId: row.provider_payment_id,
      amount: { amount: row.amount, currency: row.currency },
      idempotenceKey: row.idempotence_key ?? `refund-${row.id}`,
      ...(row.email === null ? {} : { receiptEmail: row.email }),
      description: 'Возврат оплаты подписки',
    });
  } catch (error) {
    if (!(error instanceof YooKassaError) || error.retriable) throw error;
    ctx.logger.error({ err: error, refundId }, 'billing.refund: ЮKassa отказала — нужен разбор');
    await ctx.db
      .updateTable('refunds')
      .set({ status: 'canceled' })
      .where('id', '=', refundId)
      .where('status', '=', 'pending')
      .execute();
    return { status: 'rejected', code: error.code };
  }
  await ctx.db
    .updateTable('refunds')
    .set({
      provider_refund_id: result.providerRefundId,
      ...(result.status === 'canceled' ? { status: 'canceled' } : {}),
    })
    .where('id', '=', refundId)
    .where('status', '=', 'pending')
    .execute();
  if (result.status === 'succeeded') await applyRefund(ctx, refundId);
  return { status: result.status, refundId };
}

/**
 * Уведомление `refund.*` (yookassa.process_event): GET возврата. Наш — по `provider_refund_id`;
 * сделан мимо нас (кабинет ЮKassa) — строка `external` по платежу. Прошёл — applyRefund.
 */
export async function handleRefundEvent(
  ctx: RefundContext,
  providerRefundId: string,
): Promise<void> {
  const remote = await ctx.client.getRefund(providerRefundId);
  let row = await ctx.db
    .selectFrom('refunds')
    .select(['id', 'status'])
    .where('provider_refund_id', '=', remote.id)
    .executeTakeFirst();
  if (row === undefined) {
    const payment = await ctx.db
      .selectFrom('payments')
      .select('id')
      .where('provider', '=', 'yookassa')
      .where('provider_payment_id', '=', remote.payment_id)
      .executeTakeFirst();
    if (payment === undefined) {
      ctx.logger.warn({ refundId: remote.id }, 'возврат ЮKassa по чужому платежу — пропускаем');
      return;
    }
    row = await ctx.db
      .insertInto('refunds')
      .values({
        payment_id: payment.id,
        provider_refund_id: remote.id,
        amount: valueToKopecks(remote.amount.value),
        reason: 'external',
      })
      .onConflict((oc) => oc.column('provider_refund_id').doNothing())
      .returning(['id', 'status'])
      .executeTakeFirst();
    if (row === undefined) return;
    ctx.logger.warn({ refundId: row.id }, 'возврат сделан мимо нас (кабинет ЮKassa) — записан');
  }
  if (remote.status === 'succeeded') {
    await applyRefund(ctx, row.id);
  } else if (remote.status === 'canceled') {
    await ctx.db
      .updateTable('refunds')
      .set({ status: 'canceled' })
      .where('id', '=', row.id)
      .where('status', '=', 'pending')
      .execute();
  }
}
