import { type Database, enqueueOutbox, JOB_QUEUES, kyselyJobExecutor } from '@tema/db';
import { subscriptionLapsed } from '@tema/domain';
import type { PaymentProvider, RemotePayment } from '@tema/platform';
import {
  parseStarsPayload,
  STARS_SUBSCRIPTION_PERIOD_S,
  StarsRejectedError,
} from '@tema/telegram/bot-api';
import type { Api } from 'grammy';
import type { StarTransaction } from 'grammy/types';
import { sql } from 'kysely';
import { z } from 'zod';
import { type RecomputeContext, recomputeInTransaction } from '../access/recompute.ts';
import { lockUserAccess } from '../access/sources.ts';
import { type ApplyPaymentOutcome, applyPayment } from './apply-payment.ts';
import { applyRefund } from './refunds.ts';

// Telegram Stars в worker (PLAN §8.4, §10; этап 5.4). Бот записывает апдейты в `webhook_events`
// (provider `stars`) и ставит `stars.process_event`; здесь они применяются:
// - `successful_payment` — строка платежа (резерв pre_checkout, продление по
//   `subscriptions.invoice_payload` или новая) и `applyPayment` с концом периода по Telegram;
// - `refunded_payment` — возврат: наш (`billing.refund`) или сделанный мимо нас — `external`;
// - апдейт `subscription`: `canceled` и `failed` — автопродление выключено (доступ до конца
//   периода, без запаса на продление: Telegram о повторах не сообщает, §8.4 п. 4); `active` —
//   снова включено, а при конфликте с другой подпиской с автопродлением — снова отмена у
//   Telegram и сообщение (§8.1).
// `stars.cancel` — отмена продления у Telegram (`editUserStarSubscription`): «Отменить подписку»,
// конфликт провайдеров. `stars.reconcile` раз в сутки — `getStarTransactions` от сохранённого
// смещения: оплаты и возвраты, не дошедшие апдейтом; старые резервы pre_checkout — `canceled`.

export interface StarsContext extends RecomputeContext {
  /** Закрытый канал задан (TG_CHANNEL_ID): B6 со ссылкой (applyPayment). */
  readonly channelEnabled: boolean;
}

/** Задачи, которым нужен Bot API: отмена продления и сверка. */
export interface StarsApiContext extends StarsContext {
  readonly provider: PaymentProvider;
  readonly api: Pick<Api, 'getStarTransactions'>;
}

/** Резерв pre_checkout, по которому так и не пришла оплата, отменяет сверка (§8.4 п. 2). */
export const STALE_RESERVATION_MS = 60 * 60_000;
/** `getStarTransactions`: до 100 транзакций за запрос (Bot API). */
export const STAR_TRANSACTIONS_PAGE = 100;

// ─── Апдейты бота (формы — apps/bot `starsUpdate`) ──────────────────────────

const successfulPaymentSchema = z.object({
  from_id: z.int(),
  currency: z.literal('XTR'),
  total_amount: z.int().positive(),
  invoice_payload: z.string(),
  telegram_payment_charge_id: z.string().min(1),
  subscription_expiration_date: z.int().optional(),
  is_recurring: z.boolean().optional(),
  is_first_recurring: z.boolean().optional(),
  date: z.int(),
});

const refundedPaymentSchema = z.object({
  from_id: z.int(),
  total_amount: z.int().positive(),
  invoice_payload: z.string(),
  telegram_payment_charge_id: z.string().min(1),
});

const subscriptionUpdateSchema = z.object({
  from_id: z.int(),
  invoice_payload: z.string(),
  state: z.enum(['canceled', 'active', 'failed']),
});

/** Оплата звёздами: из апдейта `successful_payment` или из сверки. */
interface StarsPaymentFact {
  readonly externalId: number;
  readonly chargeId: string;
  readonly payload: string;
  readonly amount: number;
  readonly paidAt: Date;
  /** Конец периода по Telegram (`subscription_expiration_date`); у сверки — оценка. */
  readonly periodEnd: Date | null;
  /**
   * Что это за оплата: первая оплата подписки у Telegram, продление, или неизвестно (сверка:
   * `getStarTransactions` этого не сообщает — продление, если подписка уже известна).
   */
  readonly recurring: 'first' | 'renewal' | 'unknown';
}

export type StarsPaymentOutcome =
  | ApplyPaymentOutcome
  | { readonly status: 'rejected'; readonly reason: 'unknown_user' | 'foreign_payload' };

/** Пользователь оплаты: Telegram id плательщика и пользователь из payload должны совпасть. */
async function payerOf(
  db: Database,
  externalId: number,
  payload: string,
): Promise<{ readonly userId: string } | 'unknown_user' | 'foreign_payload'> {
  const identity = await db
    .selectFrom('user_identities')
    .select('user_id')
    .where('platform', '=', 'telegram')
    .where('external_id', '=', externalId)
    .executeTakeFirst();
  if (identity === undefined) return 'unknown_user';
  // pre_checkout пропускает только счёт своего пользователя (§8.4 п. 2), поэтому расхождение —
  // ошибка данных: деньги пришли, но чьи — решает человек.
  const parsed = parseStarsPayload(payload);
  if (parsed !== null && parsed.userId !== identity.user_id) return 'foreign_payload';
  return { userId: identity.user_id };
}

/**
 * Строка `payments` под оплату (одна на `telegram_payment_charge_id`): уже привязанная (повтор
 * апдейта, сверка успела раньше), резерв pre_checkout первой оплаты или новая — продление,
 * повторное оформление старым счётом. Гонка двух обработчиков одной оплаты — одна строка
 * (UNIQUE `(provider, provider_payment_id)`).
 */
async function bindPaymentRow(
  db: Database,
  fact: StarsPaymentFact,
  userId: string,
  target: {
    readonly kind: 'initial' | 'renewal' | 'manual';
    readonly subscriptionId: string | null;
  },
): Promise<string> {
  return db.transaction().execute(async (trx) => {
    const byCharge = () =>
      trx
        .selectFrom('payments')
        .select('id')
        .where('provider', '=', 'stars')
        .where('provider_payment_id', '=', fact.chargeId)
        .executeTakeFirst();
    const bound = await byCharge();
    if (bound !== undefined) return bound.id;
    if (target.kind === 'initial') {
      const reserved = await trx
        .selectFrom('payments')
        .select('id')
        .where('provider', '=', 'stars')
        .where('user_id', '=', userId)
        .where('stars_payload', '=', fact.payload)
        .where('provider_payment_id', 'is', null)
        .where('processed_at', 'is', null)
        .orderBy('created_at', 'desc')
        .limit(1)
        .forUpdate()
        .executeTakeFirst();
      if (reserved !== undefined) {
        const updated = await trx
          .updateTable('payments')
          .set({ provider_payment_id: fact.chargeId })
          .where('id', '=', reserved.id)
          .where('provider_payment_id', 'is', null)
          .executeTakeFirst();
        if (updated.numUpdatedRows > 0n) return reserved.id;
      }
    }
    const inserted = await trx
      .insertInto('payments')
      .values({
        user_id: userId,
        subscription_id: target.subscriptionId,
        provider: 'stars',
        provider_payment_id: fact.chargeId,
        kind: target.kind,
        amount: fact.amount,
        currency: 'XTR',
        status: 'pending',
        stars_payload: fact.payload,
      })
      .onConflict((oc) => oc.columns(['provider', 'provider_payment_id']).doNothing())
      .returning('id')
      .executeTakeFirst();
    if (inserted !== undefined) return inserted.id;
    const raced = await byCharge();
    if (raced === undefined) throw new Error('stars: строка платежа не записалась');
    return raced.id;
  });
}

/**
 * Оплата звёздами → `applyPayment` (§8.4 п. 3). Вид платежа — по счёту: известная подписка
 * (`invoice_payload`) — продление; первая оплата по уже известному счёту (подписку оформили
 * заново старой ссылкой) — повторное оформление той же подписки; иначе — первая оплата.
 */
export async function applyStarsPayment(
  ctx: StarsContext,
  fact: StarsPaymentFact,
): Promise<StarsPaymentOutcome> {
  const log = ctx.logger.child({ chargeId: fact.chargeId });
  const payer = await payerOf(ctx.db, fact.externalId, fact.payload);
  if (typeof payer === 'string') {
    log.error({ reason: payer }, 'stars: оплата не применена — нужен разбор');
    return { status: 'rejected', reason: payer };
  }
  const known = await ctx.db
    .selectFrom('subscriptions')
    .select('id')
    .where('invoice_payload', '=', fact.payload)
    .where('user_id', '=', payer.userId)
    .executeTakeFirst();
  const target =
    known === undefined
      ? { kind: 'initial' as const, subscriptionId: null }
      : {
          kind: fact.recurring === 'first' ? ('manual' as const) : ('renewal' as const),
          subscriptionId: known.id,
        };
  if (known === undefined && fact.recurring === 'renewal') {
    log.warn('stars: продление неизвестной подписки — первая оплата не дошла, оформляем по нему');
  }
  const paymentRowId = await bindPaymentRow(ctx.db, fact, payer.userId, target);
  const remote: RemotePayment = {
    provider: 'stars',
    providerPaymentId: fact.chargeId,
    status: 'succeeded',
    amount: { amount: fact.amount, currency: 'XTR' },
    paymentRowId,
    paidAt: fact.paidAt,
    savedPaymentMethod: null,
    cancellation: null,
    periodEnd: fact.periodEnd,
    raw: { telegram_payment_charge_id: fact.chargeId, invoice_payload: fact.payload },
  };
  return applyPayment(ctx, remote);
}

export type StarsRefundOutcome =
  | { readonly status: 'applied' | 'unchanged'; readonly refundId: string }
  | { readonly status: 'skipped'; readonly reason: 'unknown_payment' };

/**
 * Возврат звёзд (`refunded_payment`, сверка): наш — строка `billing.refund` ждёт или уже
 * отмечена; сделанный мимо нас — строка `external`. Прошёл — `applyRefund` (откат периода,
 * пересчёт доступа). Продление после возврата у Telegram выключено: наш возврат отменил его
 * сам (src/billing/refunds.ts), чужой — `stars.cancel`.
 */
export async function applyStarsRefund(
  ctx: StarsContext,
  refund: { readonly chargeId: string; readonly amount: number },
): Promise<StarsRefundOutcome> {
  const payment = await ctx.db
    .selectFrom('payments')
    .select(['id', 'subscription_id'])
    .where('provider', '=', 'stars')
    .where('provider_payment_id', '=', refund.chargeId)
    .executeTakeFirst();
  if (payment === undefined) {
    ctx.logger.warn({ chargeId: refund.chargeId }, 'stars: возврат по неизвестному платежу');
    return { status: 'skipped', reason: 'unknown_payment' };
  }
  const rows = await ctx.db
    .selectFrom('refunds')
    .select(['id', 'status'])
    .where('payment_id', '=', payment.id)
    .where('status', '<>', 'canceled')
    .orderBy('created_at', 'desc')
    .execute();
  const done = rows.find((row) => row.status === 'succeeded');
  if (done !== undefined) return { status: 'unchanged', refundId: done.id };
  let refundId = rows.find((row) => row.status === 'pending')?.id;
  if (refundId !== undefined) {
    await ctx.db
      .updateTable('refunds')
      .set({ provider_refund_id: refund.chargeId })
      .where('id', '=', refundId)
      .where('provider_refund_id', 'is', null)
      .execute();
  } else {
    refundId = await ctx.db.transaction().execute(async (trx) => {
      const inserted = await trx
        .insertInto('refunds')
        .values({
          payment_id: payment.id,
          provider_refund_id: refund.chargeId,
          amount: refund.amount,
          reason: 'external',
        })
        .onConflict((oc) => oc.column('provider_refund_id').doNothing())
        .returning('id')
        .executeTakeFirst();
      if (inserted === undefined) {
        const existing = await trx
          .selectFrom('refunds')
          .select('id')
          .where('provider_refund_id', '=', refund.chargeId)
          .executeTakeFirstOrThrow();
        return existing.id;
      }
      if (payment.subscription_id !== null) {
        await ctx.boss.send(
          JOB_QUEUES.starsCancel,
          { subscription_id: payment.subscription_id },
          { db: kyselyJobExecutor(trx) },
        );
      }
      ctx.logger.warn({ refundId: inserted.id }, 'stars: возврат сделан мимо нас — записан');
      return inserted.id;
    });
  }
  const outcome = await applyRefund(ctx, refundId);
  return { status: outcome.status === 'applied' ? 'applied' : 'unchanged', refundId };
}

export type SubscriptionStateOutcome =
  | { readonly status: 'updated' | 'unchanged' | 'conflict'; readonly subscriptionId: string }
  | { readonly status: 'skipped'; readonly reason: 'unknown_subscription' | 'expired' };

/** Первая оплата этого счёта ещё не применена — апдейт подписки обогнал её: повтор позже. */
export class SubscriptionNotReadyError extends Error {
  override readonly name = 'SubscriptionNotReadyError';
}

/**
 * Апдейт `subscription` (§8.4 п. 4) в транзакции `trx` под блокировкой строки `users`, вместе с
 * отметкой события: сообщение о конфликте не уйдёт дважды.
 */
async function applySubscriptionState(
  ctx: StarsContext,
  trx: Database,
  update: z.infer<typeof subscriptionUpdateSchema>,
  now: Date,
): Promise<SubscriptionStateOutcome> {
  const found = await trx
    .selectFrom('subscriptions')
    .select(['id', 'user_id'])
    .where('invoice_payload', '=', update.invoice_payload)
    .executeTakeFirst();
  if (found === undefined) {
    // Оплата этого счёта ещё в очереди (задачи идут параллельно) — подождём её.
    const inFlight = await trx
      .selectFrom('webhook_events')
      .select('id')
      .where('provider', '=', 'stars')
      .where('event', '=', 'successful_payment')
      .where('processed_at', 'is', null)
      .where(sql<string>`payload ->> 'invoice_payload'`, '=', update.invoice_payload)
      .executeTakeFirst();
    if (inFlight !== undefined) {
      throw new SubscriptionNotReadyError('stars: оплата подписки ещё не применена — повтор');
    }
    return { status: 'skipped', reason: 'unknown_subscription' };
  }
  const locked = await lockUserAccess(trx, found.user_id, now);
  const subscription = await trx
    .selectFrom('subscriptions')
    .select(['id', 'user_id', 'status', 'auto_renew'])
    .where('id', '=', found.id)
    .forUpdate()
    .executeTakeFirstOrThrow();
  const log = ctx.logger.child({ subscriptionId: subscription.id, state: update.state });
  const setAutoRenew = async (autoRenew: boolean) => {
    await trx
      .updateTable('subscriptions')
      .set({ auto_renew: autoRenew })
      .where('id', '=', subscription.id)
      .execute();
    // Без автопродления нет и запаса на продление (§8.1): доступ — до конца периода.
    await recomputeInTransaction(ctx, trx, subscription.user_id, now);
  };

  if (update.state !== 'active') {
    if (!subscription.auto_renew) return { status: 'unchanged', subscriptionId: subscription.id };
    await setAutoRenew(false);
    log.info('stars: автопродление выключено у Telegram');
    return { status: 'updated', subscriptionId: subscription.id };
  }
  if (subscription.status === 'expired') {
    // Период кончился: продлевать нечего — следующая оплата оживит подписку сама.
    log.info('stars: продление включено у истёкшей подписки — ждём оплату');
    return { status: 'skipped', reason: 'expired' };
  }
  const otherRenewing = (locked?.sources.subscriptions ?? []).some(
    (other) => other.id !== subscription.id && other.autoRenew && !subscriptionLapsed(other, now),
  );
  if (otherRenewing) {
    // Конфликт провайдеров (§8.1): продлевает другая подписка — эту снова отменяем у Telegram.
    await ctx.boss.send(
      JOB_QUEUES.starsCancel,
      { subscription_id: subscription.id },
      { db: kyselyJobExecutor(trx) },
    );
    await enqueueOutbox(ctx.boss, trx, {
      user_id: subscription.user_id,
      kind: 'stars_conflict',
      priority: 'transactional',
    });
    log.warn('stars: продление включено при другой подписке с автопродлением — снова отмена');
    return { status: 'conflict', subscriptionId: subscription.id };
  }
  if (subscription.auto_renew) return { status: 'unchanged', subscriptionId: subscription.id };
  await setAutoRenew(true);
  log.info('stars: автопродление снова включено пользователем');
  return { status: 'updated', subscriptionId: subscription.id };
}

// ─── stars.process_event ─────────────────────────────────────────────────────

const processEventSchema = z.object({ event_id: z.uuid() });

export type StarsEventOutcome =
  | { readonly status: 'payment'; readonly outcome: StarsPaymentOutcome }
  | { readonly status: 'refund'; readonly outcome: StarsRefundOutcome }
  | { readonly status: 'subscription'; readonly outcome: SubscriptionStateOutcome }
  | { readonly status: 'ignored'; readonly event: string }
  | { readonly status: 'skipped'; readonly reason: 'not_found' | 'already_processed' }
  | { readonly status: 'failed'; readonly reason: 'invalid_job' | 'invalid_payload' };

export async function runStarsProcessEvent(
  ctx: StarsContext,
  data: unknown,
): Promise<StarsEventOutcome> {
  const parsed = processEventSchema.safeParse(data);
  if (!parsed.success) {
    ctx.logger.error({ issues: parsed.error.issues }, 'stars.process_event: неверные данные');
    return { status: 'failed', reason: 'invalid_job' };
  }
  const event = await ctx.db
    .selectFrom('webhook_events')
    .selectAll()
    .where('id', '=', parsed.data.event_id)
    .where('provider', '=', 'stars')
    .executeTakeFirst();
  if (event === undefined) return { status: 'skipped', reason: 'not_found' };
  if (event.processed_at !== null) return { status: 'skipped', reason: 'already_processed' };
  const markProcessed = (db: Database) =>
    db
      .updateTable('webhook_events')
      .set({ processed_at: ctx.now() })
      .where('id', '=', event.id)
      .execute();
  const invalid = async (issues: unknown): Promise<StarsEventOutcome> => {
    ctx.logger.error({ issues, eventId: event.id }, 'stars.process_event: апдейт не разобран');
    await markProcessed(ctx.db);
    return { status: 'failed', reason: 'invalid_payload' };
  };

  if (event.event === 'successful_payment') {
    const payment = successfulPaymentSchema.safeParse(event.payload);
    if (!payment.success) return invalid(payment.error.issues);
    const p = payment.data;
    const outcome = await applyStarsPayment(ctx, {
      externalId: p.from_id,
      chargeId: p.telegram_payment_charge_id,
      payload: p.invoice_payload,
      amount: p.total_amount,
      paidAt: new Date(p.date * 1000),
      periodEnd:
        p.subscription_expiration_date === undefined
          ? null
          : new Date(p.subscription_expiration_date * 1000),
      recurring: p.is_recurring === true && p.is_first_recurring !== true ? 'renewal' : 'first',
    });
    await markProcessed(ctx.db);
    return { status: 'payment', outcome };
  }
  if (event.event === 'refunded_payment') {
    const refund = refundedPaymentSchema.safeParse(event.payload);
    if (!refund.success) return invalid(refund.error.issues);
    const outcome = await applyStarsRefund(ctx, {
      chargeId: refund.data.telegram_payment_charge_id,
      amount: refund.data.total_amount,
    });
    await markProcessed(ctx.db);
    return { status: 'refund', outcome };
  }
  if (event.event.startsWith('subscription.')) {
    const update = subscriptionUpdateSchema.safeParse(event.payload);
    if (!update.success) return invalid(update.error.issues);
    const now = ctx.now();
    const outcome = await ctx.db.transaction().execute(async (trx) => {
      const result = await applySubscriptionState(ctx, trx, update.data, now);
      await markProcessed(trx);
      return result;
    });
    return { status: 'subscription', outcome };
  }
  await markProcessed(ctx.db);
  return { status: 'ignored', event: event.event };
}

// ─── stars.cancel ────────────────────────────────────────────────────────────

const cancelSchema = z.object({ subscription_id: z.uuid() });

export type StarsCancelOutcome =
  | { readonly status: 'canceled'; readonly subscriptionId: string }
  | { readonly status: 'rejected'; readonly code: string }
  | { readonly status: 'skipped'; readonly reason: 'not_found' | 'not_stars' | 'no_identity' }
  | { readonly status: 'failed'; readonly reason: 'invalid_job' };

/**
 * Отмена продления подписки Stars у Telegram (§8.4 п. 5): `editUserStarSubscription` по первой
 * оплате подписки (`provider_ref`). Флаг `auto_renew` вызывающий уже выключил сам, в своей
 * транзакции. Отказ Telegram (подписка уже отменена или кончилась) — в лог, без повторов.
 */
export async function runStarsCancel(
  ctx: StarsApiContext,
  data: unknown,
): Promise<StarsCancelOutcome> {
  const parsed = cancelSchema.safeParse(data);
  if (!parsed.success) {
    ctx.logger.error({ issues: parsed.error.issues }, 'stars.cancel: неверные данные');
    return { status: 'failed', reason: 'invalid_job' };
  }
  const row = await ctx.db
    .selectFrom('subscriptions as s')
    .leftJoin('user_identities as i', (join) =>
      join.onRef('i.user_id', '=', 's.user_id').on('i.platform', '=', 'telegram'),
    )
    .select(['s.id', 's.provider', 's.provider_ref', 'i.external_id'])
    .where('s.id', '=', parsed.data.subscription_id)
    .executeTakeFirst();
  if (row === undefined) return { status: 'skipped', reason: 'not_found' };
  if (row.provider !== 'stars' || row.provider_ref === null) {
    return { status: 'skipped', reason: 'not_stars' };
  }
  if (row.external_id === null) {
    ctx.logger.error({ subscriptionId: row.id }, 'stars.cancel: у подписчика нет Telegram id');
    return { status: 'skipped', reason: 'no_identity' };
  }
  try {
    await ctx.provider.cancelAutoRenew({
      providerRef: row.provider_ref,
      payerExternalId: row.external_id,
    });
  } catch (error) {
    if (!(error instanceof StarsRejectedError)) throw error;
    ctx.logger.warn(
      { err: error, subscriptionId: row.id },
      'stars.cancel: Telegram отказал — подписка уже отменена или закончилась',
    );
    return { status: 'rejected', code: error.code };
  }
  ctx.logger.info({ subscriptionId: row.id }, 'stars.cancel: продление отменено у Telegram');
  return { status: 'canceled', subscriptionId: row.id };
}

// ─── stars.reconcile ─────────────────────────────────────────────────────────

export interface StarsReconcileResult {
  readonly checked: number;
  /** Оплаты и возвраты, которые не дошли апдейтом и применены сверкой. */
  readonly applied: number;
  /** Резервы pre_checkout без оплаты, отменённые по сроку. */
  readonly expired: number;
  readonly offset: number;
}

type TransactionOutcome = 'applied' | 'known' | 'skipped';

async function reconcileTransaction(
  ctx: StarsContext,
  tx: StarTransaction,
): Promise<TransactionOutcome> {
  const partner = tx.source ?? tx.receiver;
  // Только счета бота: вывод на Fragment, реклама и прочее — не платежи подписки.
  if (partner?.type !== 'user' || partner.transaction_type !== 'invoice_payment') return 'skipped';
  if (tx.receiver !== undefined) {
    // Исходящая пользователю — возврат: id совпадает с id оплаты (Bot API `StarTransaction`).
    const refund = await applyStarsRefund(ctx, { chargeId: tx.id, amount: tx.amount });
    if (refund.status !== 'applied') return 'known';
    ctx.logger.warn({ chargeId: tx.id }, 'сверка Stars: возврат не дошёл апдейтом — применён');
    return 'applied';
  }
  const payload = partner.invoice_payload;
  if (payload === undefined || parseStarsPayload(payload) === null) return 'skipped';
  // Входящая: оплата счёта. Уже применена — дошла апдейтом.
  const known = await ctx.db
    .selectFrom('payments')
    .select('id')
    .where('provider', '=', 'stars')
    .where('provider_payment_id', '=', tx.id)
    .where('processed_at', 'is not', null)
    .executeTakeFirst();
  if (known !== undefined) return 'known';
  const period = partner.subscription_period ?? STARS_SUBSCRIPTION_PERIOD_S;
  const outcome = await applyStarsPayment(ctx, {
    externalId: partner.user.id,
    chargeId: tx.id,
    payload,
    amount: tx.amount,
    paidAt: new Date(tx.date * 1000),
    // Точного конца периода транзакция не сообщает: оплата + период подписки.
    periodEnd: new Date((tx.date + period) * 1000),
    recurring: 'unknown',
  });
  if (outcome.status !== 'applied' && outcome.status !== 'duplicate') return 'known';
  ctx.logger.warn({ chargeId: tx.id }, 'сверка Stars: оплата не дошла апдейтом — применена');
  return 'applied';
}

/**
 * Сверка раз в сутки (§8.4 п. 5): транзакции бота от сохранённого смещения — Telegram отдаёт их
 * от старых к новым. Смещение сохраняется после каждой страницы: сбой — повтор с неё же, а
 * применение идемпотентно. Потом — резервы pre_checkout старше часа: оплата по ним не пришла.
 */
export async function reconcileStars(ctx: StarsApiContext): Promise<StarsReconcileResult> {
  const settings = await ctx.db
    .selectFrom('app_settings')
    .select('stars_transactions_offset')
    .executeTakeFirstOrThrow();
  let offset = settings.stars_transactions_offset;
  let checked = 0;
  let applied = 0;
  for (;;) {
    const page = await ctx.api.getStarTransactions({ offset, limit: STAR_TRANSACTIONS_PAGE });
    for (const tx of page.transactions) {
      checked += 1;
      if ((await reconcileTransaction(ctx, tx)) === 'applied') applied += 1;
    }
    if (page.transactions.length === 0) break;
    offset += page.transactions.length;
    await ctx.db.updateTable('app_settings').set({ stars_transactions_offset: offset }).execute();
    if (page.transactions.length < STAR_TRANSACTIONS_PAGE) break;
  }
  // Без `processed_at`: если оплата по резерву всё же придёт, её строка найдётся (bindPaymentRow).
  const expired = await ctx.db
    .updateTable('payments')
    .set({
      status: 'canceled',
      cancellation_party: 'merchant',
      cancellation_reason: 'pre_checkout_expired',
    })
    .where('provider', '=', 'stars')
    .where('status', '=', 'pre_checkout')
    .where('created_at', '<', new Date(ctx.now().getTime() - STALE_RESERVATION_MS))
    .executeTakeFirst();
  return { checked, applied, expired: Number(expired.numUpdatedRows), offset };
}
