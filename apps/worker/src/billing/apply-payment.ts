import {
  type Database,
  enqueueOutbox,
  JOB_QUEUES,
  kyselyJobExecutor,
  loadAccessSources,
  type PaymentUpdate,
  type PgBossSender,
} from '@tema/db';
import {
  type AccessState,
  classifyDecline,
  decideSucceededPayment,
  PaymentDataError,
  type PaymentDecision,
  renewalFailure,
  resolveAccess,
} from '@tema/domain';
import type { RemotePayment, SavedPaymentMethod } from '@tema/platform';
import { sql } from 'kysely';
import { recomputeInTransaction } from '../access/recompute.ts';
import { lockUserAccess } from '../access/sources.ts';
import type { Logger } from '../logger.ts';

// applyPayment (PLAN §8.3 п. 5, §8.4; этап 5.1) — одна идемпотентная функция для вебхука,
// ответа API провайдера и сверки. Правила — `decideSucceededPayment` (@tema/domain), здесь —
// транзакция, блокировки и запись; всё — одной транзакцией (§4 принцип 4):
// 1. строка по `metadata.payment_row_id` (без него — по id провайдера); порядок блокировок —
//    `users` → `payments` → подписки (их меняют только под блокировкой `users`), как у задач
//    канала и access.recompute;
// 2. `provider_payment_id` заполняется, если пуст; окончательный исход уже обработан
//    (`processed_at`) — выходим, повтор ничего не меняет;
// 3. `succeeded` — способ оплаты (маска карты), подписка (новая, продление, повторное
//    оформление, +период при конфликте — с отменой подписки Stars у Telegram, `stars.cancel`),
//    платёж; дубль — `duplicate`, строка возврата и задача `billing.refund`; `access_state` — в
//    той же транзакции;
// 4. B6 «оплата произведена успешно» [9290] — на первую и ручную оплату, не на автопродление.
//    Канал задан — через `channel.invite` (ссылка внутри B6, если человека нет в канале), иначе
//    B6 без ссылки. Доступ появился, а B6 не нужно (продление после отказа) — обычная ссылка.
// Ошибка данных (не та сумма, чужой провайдер, платёж без своей подписки) — отказ с записью в
// лог, без исключения: задача не повторяется бесконечно (§8.3 п. 5.4), разбирает человек.

export interface ApplyPaymentContext {
  readonly db: Database;
  readonly boss: PgBossSender;
  readonly logger: Logger;
  readonly now: () => Date;
  /** Закрытый канал задан (TG_CHANNEL_ID worker): B6 — через channel.invite, со ссылкой. */
  readonly channelEnabled: boolean;
}

export type ApplyPaymentRejection =
  | 'not_found'
  | 'provider_mismatch'
  | 'payment_id_mismatch'
  | 'amount_mismatch'
  | 'bad_subscription';

export type ApplyPaymentOutcome =
  | {
      readonly status: 'applied';
      readonly paymentId: string;
      readonly subscriptionId: string;
      readonly decision: 'create' | 'extend';
      readonly accessState: AccessState;
      /** Лишняя подписка Stars (конфликт, §8.1): поставлена отмена у Telegram (`stars.cancel`). */
      readonly cancelAtProvider: boolean;
    }
  | { readonly status: 'duplicate'; readonly paymentId: string; readonly refundQueued: boolean }
  | { readonly status: 'pending' | 'canceled' | 'unchanged'; readonly paymentId: string }
  | {
      readonly status: 'rejected';
      readonly reason: ApplyPaymentRejection;
      readonly paymentId: string | null;
    };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function findPaymentId(trx: Database, remote: RemotePayment): Promise<string | undefined> {
  const query = trx.selectFrom('payments').select('id');
  if (remote.paymentRowId !== null) {
    if (!UUID.test(remote.paymentRowId)) return undefined;
    const row = await query.where('id', '=', remote.paymentRowId).executeTakeFirst();
    return row?.id;
  }
  const row = await query
    .where('provider', '=', remote.provider)
    .where('provider_payment_id', '=', remote.providerPaymentId)
    .executeTakeFirst();
  return row?.id;
}

/**
 * В цепочке «🔁 Обновить ссылку» (`superseded_by` в обе стороны) уже есть оплаченный платёж
 * (§8.3 п. 8): тогда этот — дубль.
 */
async function chainAlreadyPaid(trx: Database, paymentId: string): Promise<boolean> {
  const { rows } = await sql<{ paid: boolean }>`
    WITH RECURSIVE chain(id) AS (
      SELECT id FROM payments WHERE id = ${paymentId}
      UNION
      SELECT p.id
      FROM chain c
      JOIN payments cp ON cp.id = c.id
      JOIN payments p ON p.superseded_by = c.id OR p.id = cp.superseded_by
    )
    SELECT EXISTS (
      SELECT 1 FROM payments
      WHERE id IN (SELECT id FROM chain) AND id <> ${paymentId} AND status = 'succeeded'
    ) AS paid
  `.execute(trx);
  return rows[0]?.paid === true;
}

/**
 * Способ оплаты по id ЮKassa: новый — строкой, известный — обновлённой маской. Числится за
 * другим пользователем — `null` (так быть не должно; в лог — ошибка, чужой способ не берём).
 */
async function upsertPaymentMethod(
  trx: Database,
  userId: string,
  method: SavedPaymentMethod,
): Promise<{ readonly id: string; readonly active: boolean } | null> {
  const card = {
    card_first6: method.cardFirst6,
    card_last4: method.cardLast4,
    card_type: method.cardType,
    expiry_month: method.expiryMonth,
    expiry_year: method.expiryYear,
  };
  const row = await trx
    .insertInto('payment_methods')
    .values({ user_id: userId, provider_pm_id: method.id, type: method.type, ...card })
    .onConflict((oc) =>
      oc.column('provider_pm_id').doUpdateSet(card).where('payment_methods.user_id', '=', userId),
    )
    .returning(['id', 'status'])
    .executeTakeFirst();
  return row === undefined ? null : { id: row.id, active: row.status === 'active' };
}

export async function applyPayment(
  ctx: ApplyPaymentContext,
  remote: RemotePayment,
): Promise<ApplyPaymentOutcome> {
  const now = ctx.now();
  const log = ctx.logger.child({
    provider: remote.provider,
    providerPaymentId: remote.providerPaymentId,
    paymentRowId: remote.paymentRowId,
  });
  const reject = (reason: ApplyPaymentRejection, paymentId: string | null) => {
    log.error({ reason, paymentId }, 'applyPayment: платёж не применён — нужен разбор');
    return { status: 'rejected', reason, paymentId } as const;
  };

  return ctx.db.transaction().execute(async (trx): Promise<ApplyPaymentOutcome> => {
    const paymentId = await findPaymentId(trx, remote);
    if (paymentId === undefined) return reject('not_found', null);
    const owner = await trx
      .selectFrom('payments')
      .select('user_id')
      .where('id', '=', paymentId)
      .executeTakeFirstOrThrow();
    const locked = await lockUserAccess(trx, owner.user_id, now);
    if (locked === undefined) return reject('not_found', paymentId);
    const row = await trx
      .selectFrom('payments')
      .selectAll()
      .where('id', '=', paymentId)
      .forUpdate()
      .executeTakeFirstOrThrow();

    if (row.provider !== remote.provider) return reject('provider_mismatch', row.id);
    if (row.provider_payment_id !== null && row.provider_payment_id !== remote.providerPaymentId) {
      return reject('payment_id_mismatch', row.id);
    }
    if (row.processed_at !== null) return { status: 'unchanged', paymentId: row.id };

    const base = {
      provider_payment_id: remote.providerPaymentId,
      raw: JSON.stringify(remote.raw ?? null),
    };
    const updatePayment = (values: PaymentUpdate) =>
      trx
        .updateTable('payments')
        .set({ ...base, ...values })
        .where('id', '=', row.id)
        .execute();

    if (remote.status === 'pending') {
      await updatePayment(row.status === 'creating' ? { status: 'pending' } : {});
      return { status: 'pending', paymentId: row.id };
    }
    if (remote.status === 'canceled') {
      await updatePayment({
        status: 'canceled',
        cancellation_party: remote.cancellation?.party ?? null,
        cancellation_reason: remote.cancellation?.reason ?? null,
        processed_at: now,
      });
      log.info({ cancellation: remote.cancellation }, 'applyPayment: платёж отменён');
      if (row.kind === 'renewal' && row.subscription_id !== null) {
        await renewalDeclined(ctx, trx, {
          paymentId: row.id,
          userId: row.user_id,
          subscriptionId: row.subscription_id,
          reason: remote.cancellation?.reason ?? null,
          now,
        });
      }
      return { status: 'canceled', paymentId: row.id };
    }

    if (remote.amount.amount !== row.amount || remote.amount.currency !== row.currency) {
      return reject('amount_mismatch', row.id);
    }
    const paidAt = remote.paidAt ?? now;
    const method =
      remote.savedPaymentMethod !== null && row.provider === 'yookassa'
        ? await upsertPaymentMethod(trx, row.user_id, remote.savedPaymentMethod)
        : null;
    if (remote.savedPaymentMethod !== null && row.provider === 'yookassa' && method === null) {
      log.error(
        { paymentId: row.id },
        'applyPayment: способ оплаты числится за другим пользователем — без автопродления',
      );
    }
    const subscriptions = await trx
      .selectFrom('subscriptions')
      .selectAll()
      .where('user_id', '=', row.user_id)
      .where((eb) =>
        eb.or([
          eb('status', 'in', ['active', 'past_due']),
          ...(row.subscription_id === null ? [] : [eb('id', '=', row.subscription_id)]),
        ]),
      )
      .execute();
    const [plan, settings] = await Promise.all([
      trx
        .selectFrom('plans')
        .select(['id', 'period_days'])
        .where('is_active', '=', true)
        .executeTakeFirstOrThrow(),
      trx.selectFrom('app_settings').select('duplicate_policy').executeTakeFirstOrThrow(),
    ]);

    let decision: PaymentDecision;
    try {
      decision = decideSucceededPayment({
        payment: {
          provider: row.provider,
          kind: row.kind,
          subscriptionId: row.subscription_id,
          chainAlreadyPaid: await chainAlreadyPaid(trx, row.id),
          canAutoRenew: row.provider === 'stars' || method?.active === true,
          providerPeriodEnd: remote.periodEnd,
        },
        subscriptions: subscriptions.map((subscription) => ({
          id: subscription.id,
          provider: subscription.provider,
          status: subscription.status,
          autoRenew: subscription.auto_renew,
          currentPeriodEnd: subscription.current_period_end,
          graceUntil: subscription.grace_until,
          periodDays: subscription.period_days,
        })),
        planPeriodDays: plan.period_days,
        duplicatePolicy: settings.duplicate_policy,
        now,
      });
    } catch (error) {
      if (error instanceof PaymentDataError) {
        log.error({ err: error }, 'applyPayment: ошибка данных');
        return reject('bad_subscription', row.id);
      }
      throw error;
    }

    if (decision.type === 'duplicate') {
      await updatePayment({
        status: 'duplicate',
        paid_at: paidAt,
        processed_at: now,
        payment_method_id: method?.id ?? null,
      });
      // Дубль период не продлевает (§8.3 п. 8): возврат с ключом `refund-<payment_id>` — строка
      // и задача `billing.refund` в этой же транзакции.
      const refund = await trx
        .insertInto('refunds')
        .values({
          payment_id: row.id,
          amount: row.amount,
          reason: 'duplicate',
          idempotence_key: `refund-${row.id}`,
        })
        .onConflict((oc) => oc.column('idempotence_key').doNothing())
        .returning('id')
        .executeTakeFirst();
      if (refund !== undefined) {
        await ctx.boss.send(
          JOB_QUEUES.billingRefund,
          { refund_id: refund.id },
          { db: kyselyJobExecutor(trx) },
        );
      }
      log.warn('applyPayment: дубль оплаты — период не продлён, возврат поставлен');
      return { status: 'duplicate', paymentId: row.id, refundQueued: refund !== undefined };
    }

    let subscriptionId: string;
    let periodNo: number;
    if (decision.type === 'create') {
      const created = await trx
        .insertInto('subscriptions')
        .values({
          user_id: row.user_id,
          plan_id: plan.id,
          provider: row.provider,
          auto_renew: decision.autoRenew,
          current_period_start: decision.periodStart,
          current_period_end: decision.periodEnd,
          next_charge_at:
            row.provider === 'yookassa' && decision.autoRenew ? decision.periodEnd : null,
          payment_method_id: row.provider === 'yookassa' ? (method?.id ?? null) : null,
          provider_ref: row.provider === 'stars' ? remote.providerPaymentId : null,
          invoice_payload: row.provider === 'stars' ? row.stars_payload : null,
          price_amount: row.amount,
          price_currency: row.currency,
          period_days: plan.period_days,
        })
        .returning(['id', 'period_no'])
        .executeTakeFirstOrThrow();
      subscriptionId = created.id;
      periodNo = created.period_no;
    } else {
      const target = subscriptions.find(
        (subscription) => subscription.id === decision.subscriptionId,
      );
      if (target === undefined) throw new Error('applyPayment: подписка решения не загружена');
      const updated = await trx
        .updateTable('subscriptions')
        .set({
          status: 'active',
          auto_renew: decision.autoRenew,
          current_period_start: decision.periodStart,
          current_period_end: decision.periodEnd,
          next_charge_at:
            target.provider === 'yookassa' && decision.autoRenew ? decision.periodEnd : null,
          grace_until: null,
          dunning_attempt: 0,
          expired_at: null,
          period_no: sql<number>`period_no + 1`,
          // Оплата с новым сохранённым способом — дальше списываем его.
          ...(method?.active === true ? { payment_method_id: method.id } : {}),
          // Повторное оформление — по цене этой оплаты (§8.1: цена фиксируется при оформлении).
          ...(row.kind === 'initial' ? { price_amount: row.amount } : {}),
          // Stars: новая подписка у Telegram на тот же счёт (оплатили старую ссылку заново) —
          // отменять продление дальше по её первой оплате (§8.4 п. 5).
          ...(row.provider === 'stars' && row.kind !== 'renewal'
            ? { provider_ref: remote.providerPaymentId, price_amount: row.amount }
            : {}),
        })
        .where('id', '=', target.id)
        .returning(['id', 'period_no'])
        .executeTakeFirstOrThrow();
      subscriptionId = updated.id;
      periodNo = updated.period_no;
    }
    await updatePayment({
      status: 'succeeded',
      paid_at: paidAt,
      processed_at: now,
      subscription_id: subscriptionId,
      period_no: periodNo,
      period_start: decision.periodStart,
      period_end: decision.periodEnd,
      payment_method_id: method?.id ?? null,
    });
    if (decision.type === 'create' && decision.cancelAtProvider) {
      // Конфликт провайдеров (§8.1): деньги засчитаны +периодом без автопродления, а продлевать
      // подписку дальше будет Telegram — отмена у него (`stars.cancel`) в этой же транзакции.
      await ctx.boss.send(
        JOB_QUEUES.starsCancel,
        { subscription_id: subscriptionId },
        { db: kyselyJobExecutor(trx) },
      );
      log.warn(
        { subscriptionId },
        'applyPayment: конфликт провайдеров — подписка Stars без автопродления, отмена у Telegram',
      );
    }

    // Состояние доступа — в той же транзакции: access.recompute не увидит перехода и не выдаст
    // вторую ссылку в канал; ссылку и B6 ставит оплата.
    const after = await loadAccessSources(trx, row.user_id);
    const access = resolveAccess(after ?? locked.sources, now);
    if (access.state !== locked.accessState) {
      await trx
        .updateTable('users')
        .set({ access_state: access.state, access_state_changed_at: now })
        .where('id', '=', row.user_id)
        .execute();
    }
    const gained = locked.accessState === 'inactive' && access.hasAccess;
    const announce = row.kind !== 'renewal';
    const inviteJob = (data: { user_id: string; b6_payment_id?: string }) =>
      ctx.boss.send(JOB_QUEUES.channelInvite, data, { db: kyselyJobExecutor(trx) });
    if (announce && ctx.channelEnabled) {
      await inviteJob({ user_id: row.user_id, b6_payment_id: row.id });
    } else {
      if (announce) {
        await enqueueOutbox(ctx.boss, trx, {
          user_id: row.user_id,
          kind: 'b6',
          priority: 'transactional',
          notification: { kind: 'b6', ref: row.id },
        });
      }
      // Канал не задан — задача ждёт в очереди, как у триала (§7.4).
      if (gained) await inviteJob({ user_id: row.user_id });
    }
    log.info(
      {
        paymentId: row.id,
        subscriptionId,
        decision: decision.type,
        from: locked.accessState,
        to: access.state,
      },
      'applyPayment: оплата применена',
    );
    return {
      status: 'applied',
      paymentId: row.id,
      subscriptionId,
      decision: decision.type,
      accessState: access.state,
      cancelAtProvider: decision.type === 'create' && decision.cancelAtProvider,
    };
  });
}

/**
 * Автосписание не прошло (§8.3 «Автопродление», §19 п. 6; этап 5.3). Под блокировкой строки
 * `users` вызывающего: мягкий отказ — `past_due`, следующая попытка D+1/3/5 и доступ до её
 * исхода, B8 с датой (у `internal_timeout` — повтор через 5 минут, без сообщения); жёсткий
 * отказ или попытки кончились — способ оплаты `invalid` (жёсткий), подписка `expired`,
 * автопродление выключено, B8 с кнопками оплаты вместо B4 и удаление из канала. Автопродление
 * уже выключили (отказ по 376-ФЗ) — повторов нет, доступ — до конца периода или grace.
 */
export async function renewalDeclined(
  ctx: ApplyPaymentContext,
  trx: Database,
  failure: {
    readonly paymentId: string;
    readonly userId: string;
    readonly subscriptionId: string;
    readonly reason: string | null;
    readonly now: Date;
  },
): Promise<void> {
  const { now } = failure;
  const subscription = await trx
    .selectFrom('subscriptions')
    .selectAll()
    .where('id', '=', failure.subscriptionId)
    .forUpdate()
    .executeTakeFirst();
  if (
    subscription === undefined ||
    subscription.provider !== 'yookassa' ||
    subscription.status === 'expired' ||
    !subscription.auto_renew
  ) {
    return;
  }
  const failedAttempts = subscription.dunning_attempt + 1;
  const decision = renewalFailure({
    periodEnd: subscription.current_period_end,
    failedAttempts,
    reason: failure.reason,
    now,
  });
  const log = ctx.logger.child({ subscriptionId: subscription.id, paymentId: failure.paymentId });
  if (decision.type === 'retry') {
    await trx
      .updateTable('subscriptions')
      .set({
        status: 'past_due',
        dunning_attempt: failedAttempts,
        next_charge_at: decision.nextChargeAt,
        grace_until: decision.graceUntil,
      })
      .where('id', '=', subscription.id)
      .execute();
    if (classifyDecline(failure.reason) !== 'retry_now') {
      await enqueueOutbox(ctx.boss, trx, {
        user_id: failure.userId,
        kind: 'b8',
        priority: 'transactional',
        notification: { kind: 'b8', ref: failure.paymentId },
        b8: { outcome: 'retry', next_charge_at: decision.nextChargeAt.toISOString() },
      });
    }
    await recomputeInTransaction(ctx, trx, failure.userId, now);
    log.info(
      { reason: failure.reason, failedAttempts, nextChargeAt: decision.nextChargeAt },
      'автосписание не прошло — повтор по расписанию',
    );
    return;
  }
  if (decision.reason === 'hard' && subscription.payment_method_id !== null) {
    await trx
      .updateTable('payment_methods')
      .set({ status: 'invalid' })
      .where('id', '=', subscription.payment_method_id)
      .where('status', '=', 'active')
      .execute();
  }
  await trx
    .updateTable('subscriptions')
    .set({
      status: 'expired',
      auto_renew: false,
      next_charge_at: null,
      grace_until: null,
      expired_at: now,
      dunning_attempt: failedAttempts,
    })
    .where('id', '=', subscription.id)
    .execute();
  await enqueueOutbox(ctx.boss, trx, {
    user_id: failure.userId,
    kind: 'b8',
    priority: 'transactional',
    notification: { kind: 'b8', ref: failure.paymentId },
    b8: { outcome: 'stopped' },
  });
  // B4 не ставим: B8 уже предлагает оплатить; удаление из канала — как обычно.
  await recomputeInTransaction(ctx, trx, failure.userId, now, { notifyLoss: false });
  log.warn(
    { reason: failure.reason, why: decision.reason },
    'автосписание не прошло — автопродление выключено',
  );
}
