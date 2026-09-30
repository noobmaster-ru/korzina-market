import { type Database, enqueueOutbox, markPaymentCreated, type PgBossSender } from '@tema/db';
import type { PaymentProvider } from '@tema/platform';
import { toRemotePayment, type YooKassaClient, YooKassaError } from '@tema/yookassa';
import { z } from 'zod';
import type { Logger } from '../logger.ts';
import { type ApplyPaymentOutcome, applyPayment } from './apply-payment.ts';

// Задачи ЮKassa в worker (PLAN §8.3, §10; этап 5.2):
// - `yookassa.create_link` — ссылка в боте (B5): бот записал строку `payments` (`creating`),
//   здесь — платёж ЮKassa с ключом строки и B5. С `supersedes` («🔁 Обновить ссылку», §8.3 п. 4)
//   сначала спрашиваем прежний платёж: оплачен — передаём в applyPayment (B6), новый не нужен;
//   иначе новая ссылка встаёт в то же сообщение B5 (`edit_message_id`, решение 30.09.2026).
// - `yookassa.process_event` — уведомление: GET платежа (источник истины, §8.3 п. 6) и
//   applyPayment. Возвраты (`refund.*`) — src/billing/refunds.ts.
// - `yookassa.reconcile_pending` (раз в 2 минуты) и `yookassa.reconcile_daily` (раз в сутки) —
//   сверка (§8.3 п. 7): вебхук потерялся, процесс упал между запросом и записью ответа.
// Временная ошибка ЮKassa — исключение: задачу повторит pg-boss с тем же ключом идемпотентности.

export interface YooKassaWorkerContext {
  readonly db: Database;
  readonly boss: PgBossSender;
  readonly logger: Logger;
  readonly now: () => Date;
  /** Закрытый канал задан (TG_CHANNEL_ID): B6 со ссылкой (applyPayment). */
  readonly channelEnabled: boolean;
  readonly provider: PaymentProvider;
  readonly client: Pick<YooKassaClient, 'listPayments' | 'getRefund'>;
  /** `confirmation.return_url` — чат с ботом (§8.3 п. 2). */
  readonly returnUrl: string;
}

const applyContext = (ctx: YooKassaWorkerContext) => ({
  db: ctx.db,
  boss: ctx.boss,
  logger: ctx.logger,
  now: ctx.now,
  channelEnabled: ctx.channelEnabled,
});

/** Окно сверки ожидающих платежей: ЮKassa сама отменяет неоплаченные через час (§8.3 п. 3). */
export const RECONCILE_PENDING_WINDOW_MS = 70 * 60_000;
/** Окно суточной сверки — с запасом на опоздание запуска. */
export const RECONCILE_DAILY_WINDOW_MS = 26 * 60 * 60_000;

// ─── yookassa.create_link ────────────────────────────────────────────────────

const createLinkSchema = z.object({
  payment_id: z.uuid(),
  supersedes: z.uuid().optional(),
  edit_message_id: z.string().regex(/^\d+$/).optional(),
});

export type CreateLinkOutcome =
  | { readonly status: 'sent'; readonly paymentId: string }
  /** Прежний платёж цепочки оплачен — применён, новая ссылка не нужна. */
  | { readonly status: 'previous_paid'; readonly paymentId: string }
  /** Платёж уже не ждёт оплаты (оплачен, отменён): ссылка не нужна. */
  | { readonly status: 'skipped'; readonly reason: 'not_found' | 'not_pending' }
  /** ЮKassa отказала окончательно (ошибка запроса): строка отменена, пользователю — поддержка. */
  | { readonly status: 'rejected'; readonly code: string }
  | { readonly status: 'failed'; readonly reason: 'invalid_job' };

export async function runCreateLink(
  ctx: YooKassaWorkerContext,
  data: unknown,
): Promise<CreateLinkOutcome> {
  const parsed = createLinkSchema.safeParse(data);
  if (!parsed.success) {
    ctx.logger.error({ issues: parsed.error.issues }, 'yookassa.create_link: неверные данные');
    return { status: 'failed', reason: 'invalid_job' };
  }
  const { payment_id: paymentId, supersedes, edit_message_id: editMessageId } = parsed.data;
  const load = () =>
    ctx.db
      .selectFrom('payments')
      .selectAll()
      .where('id', '=', paymentId)
      .where('provider', '=', 'yookassa')
      .executeTakeFirst();
  let row = await load();
  if (row === undefined) return { status: 'skipped', reason: 'not_found' };

  if (supersedes !== undefined && row.status === 'creating') {
    const previous = await ctx.db
      .selectFrom('payments')
      .select('provider_payment_id')
      .where('id', '=', supersedes)
      .executeTakeFirst();
    if (previous?.provider_payment_id != null) {
      const remote = await ctx.provider.getPayment(previous.provider_payment_id);
      if (remote.status === 'succeeded') {
        await applyPayment(applyContext(ctx), remote);
        await ctx.db
          .updateTable('payments')
          .set({
            status: 'canceled',
            cancellation_party: 'merchant',
            cancellation_reason: 'previous_link_paid',
            processed_at: ctx.now(),
          })
          .where('id', '=', row.id)
          .where('status', '=', 'creating')
          .execute();
        return { status: 'previous_paid', paymentId: row.id };
      }
    }
  }

  if (row.status === 'creating') {
    const [user, plan] = await Promise.all([
      ctx.db
        .selectFrom('users')
        .select('email')
        .where('id', '=', row.user_id)
        .executeTakeFirstOrThrow(),
      ctx.db
        .selectFrom('plans')
        .select('title')
        .where('is_active', '=', true)
        .executeTakeFirstOrThrow(),
    ]);
    try {
      const created = await ctx.provider.createPayment({
        amount: { amount: row.amount, currency: 'RUB' },
        idempotenceKey: row.idempotence_key ?? `bot-${row.id}`,
        description: plan.title,
        metadata: { paymentRowId: row.id, subscriptionId: null, kind: 'initial', periodNo: 1 },
        savePaymentMethod: true,
        ...(user.email === null ? {} : { receiptEmail: user.email }),
        returnUrl: ctx.returnUrl,
      });
      await markPaymentCreated(ctx.db, row.id, {
        providerPaymentId: created.payment.providerPaymentId,
        confirmationUrl: created.confirmationUrl,
        raw: created.payment.raw,
      });
      if (created.payment.status !== 'pending') {
        await applyPayment(applyContext(ctx), created.payment);
      }
    } catch (error) {
      if (!(error instanceof YooKassaError) || error.retriable) throw error;
      ctx.logger.error(
        { err: error, paymentId: row.id },
        'yookassa.create_link: ЮKassa отказала — ссылки не будет',
      );
      await ctx.db.transaction().execute(async (trx) => {
        await trx
          .updateTable('payments')
          .set({
            status: 'canceled',
            cancellation_party: 'merchant',
            cancellation_reason: `create_failed: ${error.code}`.slice(0, 200),
            processed_at: ctx.now(),
          })
          .where('id', '=', paymentId)
          .where('status', '=', 'creating')
          .execute();
        // Кнопку нажали — ответ нужен: контакт поддержки.
        await enqueueOutbox(ctx.boss, trx, {
          user_id: row?.user_id ?? '',
          kind: 'support',
          priority: 'reply',
        });
      });
      return { status: 'rejected', code: error.code };
    }
    row = await load();
  }
  if (row === undefined || row.status !== 'pending' || row.confirmation_url === null) {
    return { status: 'skipped', reason: 'not_pending' };
  }
  const payUrl = row.confirmation_url;
  const userId = row.user_id;
  await ctx.db.transaction().execute((trx) =>
    enqueueOutbox(ctx.boss, trx, {
      user_id: userId,
      kind: 'b5',
      priority: 'reply',
      pay_url: payUrl,
      payment_id: paymentId,
      ...(editMessageId === undefined ? {} : { edit_message_id: editMessageId }),
    }),
  );
  return { status: 'sent', paymentId };
}

// ─── yookassa.process_event ──────────────────────────────────────────────────

const processEventSchema = z.object({ event_id: z.uuid() });

export type ProcessEventOutcome =
  | { readonly status: 'applied'; readonly outcome: ApplyPaymentOutcome }
  | { readonly status: 'ignored'; readonly event: string }
  | {
      readonly status: 'skipped';
      readonly reason: 'not_found' | 'already_processed' | 'unknown_payment';
    }
  | { readonly status: 'failed'; readonly reason: 'invalid_job' };

/** Возвраты по уведомлению `refund.*` — src/billing/refunds.ts (передаётся при регистрации). */
export type RefundEventHandler = (refundId: string) => Promise<void>;

export async function runProcessEvent(
  ctx: YooKassaWorkerContext,
  data: unknown,
  onRefund?: RefundEventHandler,
): Promise<ProcessEventOutcome> {
  const parsed = processEventSchema.safeParse(data);
  if (!parsed.success) {
    ctx.logger.error({ issues: parsed.error.issues }, 'yookassa.process_event: неверные данные');
    return { status: 'failed', reason: 'invalid_job' };
  }
  const event = await ctx.db
    .selectFrom('webhook_events')
    .selectAll()
    .where('id', '=', parsed.data.event_id)
    .executeTakeFirst();
  if (event === undefined) return { status: 'skipped', reason: 'not_found' };
  if (event.processed_at !== null) return { status: 'skipped', reason: 'already_processed' };
  const markProcessed = () =>
    ctx.db
      .updateTable('webhook_events')
      .set({ processed_at: ctx.now() })
      .where('id', '=', event.id)
      .execute();

  if (event.event.startsWith('payment.')) {
    let outcome: ApplyPaymentOutcome;
    try {
      outcome = await applyPayment(
        applyContext(ctx),
        await ctx.provider.getPayment(event.object_id),
      );
    } catch (error) {
      if (error instanceof YooKassaError && error.status === 404) {
        ctx.logger.warn(
          { objectId: event.object_id },
          'yookassa.process_event: платежа нет в ЮKassa',
        );
        await markProcessed();
        return { status: 'skipped', reason: 'unknown_payment' };
      }
      throw error;
    }
    await markProcessed();
    return { status: 'applied', outcome };
  }
  if (event.event.startsWith('refund.') && onRefund !== undefined) {
    await onRefund(event.object_id);
  }
  // payment_method.active и прочее — нам не нужно (способ сохраняется с оплатой).
  await markProcessed();
  return { status: 'ignored', event: event.event };
}

// ─── Сверка (§8.3 п. 7) ──────────────────────────────────────────────────────

export interface ReconcileResult {
  readonly checked: number;
  readonly applied: number;
  readonly canceled: number;
}

/**
 * Платежи `creating`/`pending` за последние 70 минут. С id ЮKassa — GET. Без id (процесс упал
 * между запросом и записью ответа, §18 п. 5) — ищем в списке ЮKassa по `metadata.payment_row_id`.
 * `creating` старше окна, которых в ЮKassa нет, — платёж так и не создан: `canceled`.
 */
export async function reconcilePending(ctx: YooKassaWorkerContext): Promise<ReconcileResult> {
  const now = ctx.now();
  const since = new Date(now.getTime() - RECONCILE_PENDING_WINDOW_MS);
  const open = await ctx.db
    .selectFrom('payments')
    .select(['id', 'status', 'provider_payment_id', 'created_at'])
    .where('provider', '=', 'yookassa')
    .where('status', 'in', ['creating', 'pending'])
    .where('created_at', '>', new Date(now.getTime() - RECONCILE_DAILY_WINDOW_MS))
    .orderBy('created_at')
    .execute();
  let applied = 0;
  let canceled = 0;
  const unknown = open.filter((row) => row.provider_payment_id === null);
  for (const row of open) {
    if (row.provider_payment_id === null || row.created_at <= since) continue;
    try {
      const outcome = await applyPayment(
        applyContext(ctx),
        await ctx.provider.getPayment(row.provider_payment_id),
      );
      if (outcome.status !== 'pending') applied += 1;
    } catch (error) {
      ctx.logger.warn({ err: error, paymentId: row.id }, 'сверка ЮKassa: платёж не проверен');
    }
  }
  if (unknown.length > 0) {
    const found = new Set<string>();
    const earliest = unknown[0]?.created_at ?? since;
    for await (const payment of listSince(ctx, new Date(earliest.getTime() - 60_000))) {
      const rowId = payment.metadata?.payment_row_id;
      if (rowId === undefined || !unknown.some((row) => row.id === rowId)) continue;
      found.add(rowId);
      const outcome = await applyPayment(applyContext(ctx), toRemotePayment(payment));
      if (outcome.status !== 'rejected') applied += 1;
    }
    const stale = unknown.filter((row) => !found.has(row.id) && row.created_at <= since);
    if (stale.length > 0) {
      const result = await ctx.db
        .updateTable('payments')
        .set({
          status: 'canceled',
          cancellation_party: 'merchant',
          cancellation_reason: 'not_created',
          processed_at: now,
        })
        .where(
          'id',
          'in',
          stale.map((row) => row.id),
        )
        .where('status', '=', 'creating')
        .executeTakeFirst();
      canceled = Number(result.numUpdatedRows);
    }
  }
  return { checked: open.length, applied, canceled };
}

/** Раз в сутки: все платежи ЮKassa за 26 часов с нашей строкой — через applyPayment. */
export async function reconcileDaily(ctx: YooKassaWorkerContext): Promise<ReconcileResult> {
  const since = new Date(ctx.now().getTime() - RECONCILE_DAILY_WINDOW_MS);
  let checked = 0;
  let applied = 0;
  for await (const payment of listSince(ctx, since)) {
    checked += 1;
    if (payment.metadata?.payment_row_id === undefined || payment.amount.currency !== 'RUB') {
      continue;
    }
    const outcome = await applyPayment(applyContext(ctx), toRemotePayment(payment));
    if (outcome.status !== 'unchanged' && outcome.status !== 'rejected') applied += 1;
  }
  return { checked, applied, canceled: 0 };
}

async function* listSince(ctx: YooKassaWorkerContext, since: Date) {
  let cursor: string | undefined;
  do {
    const page = await ctx.client.listPayments({
      createdAtGte: since,
      ...(cursor === undefined ? {} : { cursor }),
    });
    yield* page.items;
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);
}
