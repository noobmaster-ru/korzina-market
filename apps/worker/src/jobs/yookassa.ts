import { JOB_QUEUES } from '@tema/db';
import type { PaymentProvider } from '@tema/platform';
import { createYooKassaClient, type YooKassaClient, yookassaProvider } from '@tema/yookassa';
import type { PgBoss, Queue, SendOptions } from 'pg-boss';
import { type ChargeResult, runChargeDue } from '../billing/charge.ts';
import { handleRefundEvent, type RefundJobOutcome, runRefund } from '../billing/refunds.ts';
import {
  type CreateLinkOutcome,
  type ProcessEventOutcome,
  type ReconcileResult,
  reconcileDaily,
  reconcilePending,
  runCreateLink,
  runProcessEvent,
  type YooKassaWorkerContext,
} from '../billing/yookassa.ts';
import type { JobDeps } from '../jobs.ts';

/**
 * Задачи ЮKassa (PLAN §8.3, §10; этап 5.2): ссылка в боте, уведомления, сверки. Логика —
 * src/billing/yookassa.ts. Очереди создаются всегда: их ставят бот (ссылка) и API (вебхук).
 * Без YOOKASSA_SHOP_ID обработчиков нет — задачи ждут в очереди.
 */

/** Сверка ожидающих — раз в 2 минуты, суточная — ночью по Москве (03:30 МСК = 00:30 UTC). */
export const RECONCILE_PENDING_CRON = '*/2 * * * *';
export const RECONCILE_DAILY_CRON = '30 0 * * *';
/** Автосписания — раз в 10 минут (§8.3, §10). */
export const CHARGE_DUE_CRON = '*/10 * * * *';

export const YOOKASSA_QUEUE_OPTIONS = {
  // Ссылку ждут сразу (ответ на кнопку); повторы — сбой ЮKassa, тот же ключ.
  [JOB_QUEUES.yookassaCreateLink]: {
    retryLimit: 5,
    retryDelay: 5,
    retryBackoff: true,
    retryDelayMax: 300,
    expireInSeconds: 120,
    notify: true,
  },
  // Уведомление: повторы до суток — ЮKassa могла лечь; дальше подберёт суточная сверка.
  [JOB_QUEUES.yookassaProcessEvent]: {
    retryLimit: 30,
    retryDelay: 30,
    retryBackoff: true,
    retryDelayMax: 3600,
    expireInSeconds: 120,
    notify: true,
  },
  [JOB_QUEUES.yookassaReconcilePending]: { retryLimit: 1, expireInSeconds: 110 },
  // Автосписания: одна задача в работе (singleton, §10), следующая — по расписанию.
  [JOB_QUEUES.billingChargeDue]: { policy: 'singleton', retryLimit: 0, expireInSeconds: 540 },
  // Возврат: повторы — сбой ЮKassa, ключ идемпотентности тот же.
  [JOB_QUEUES.billingRefund]: {
    retryLimit: 20,
    retryDelay: 30,
    retryBackoff: true,
    retryDelayMax: 3600,
    expireInSeconds: 120,
    notify: true,
  },
  [JOB_QUEUES.yookassaReconcileDaily]: {
    retryLimit: 3,
    retryDelay: 600,
    expireInSeconds: 1800,
  },
} as const satisfies Record<string, Omit<Queue, 'name'>>;

const SCHEDULE_OPTIONS = { retryLimit: 1 } as const satisfies SendOptions;

export interface YooKassaRegistrationOptions {
  /** Для тестов: подменный сервер ЮKassa (клиент и провайдер), адрес возврата, часы. */
  readonly provider?: PaymentProvider;
  readonly client?: Pick<YooKassaClient, 'listPayments' | 'getRefund'>;
  readonly returnUrl?: string;
  readonly now?: () => Date;
}

export async function registerYooKassa(
  boss: PgBoss,
  deps: JobDeps,
  options: YooKassaRegistrationOptions = {},
): Promise<void> {
  for (const [queue, queueOptions] of Object.entries(YOOKASSA_QUEUE_OPTIONS)) {
    await boss.createQueue(queue, queueOptions);
    // Политику задаёт только createQueue новой очереди — менять её pg-boss не даёт.
    const { policy: _policy, ...updatable } = queueOptions as Omit<Queue, 'name'>;
    await boss.updateQueue(queue, updatable);
  }
  // Очереди последствий оплаты (сообщения, канал): createQueue идемпотентен.
  for (const target of [JOB_QUEUES.outboxDispatch, JOB_QUEUES.channelInvite]) {
    await boss.createQueue(target);
  }
  const logger = deps.logger.child({ component: 'yookassa' });
  const config = deps.config.yookassa;
  const client =
    options.client ?? (config === undefined ? undefined : createYooKassaClient(config));
  const provider =
    options.provider ??
    (config === undefined
      ? undefined
      : yookassaProvider({ client: createYooKassaClient(config), receipt: config.receipt }));
  const returnUrl = options.returnUrl ?? config?.returnUrl;
  if (client === undefined || provider === undefined || returnUrl === undefined) {
    logger.warn('yookassa: ЮKassa не настроена (YOOKASSA_SHOP_ID) — задачи оплаты ждут в очереди');
    return;
  }
  const ctx: YooKassaWorkerContext = {
    db: deps.db,
    boss,
    logger,
    now: options.now ?? (() => new Date()),
    channelEnabled: deps.config.channel !== undefined,
    provider,
    client,
    returnUrl,
  };

  await boss.work<object, CreateLinkOutcome | null>(JOB_QUEUES.yookassaCreateLink, async ([job]) =>
    job === undefined ? null : runCreateLink(ctx, job.data),
  );
  const onRefund = (refundId: string) => handleRefundEvent(ctx, refundId);
  await boss.work<object, ProcessEventOutcome | null>(
    JOB_QUEUES.yookassaProcessEvent,
    async ([job]) => (job === undefined ? null : runProcessEvent(ctx, job.data, onRefund)),
  );
  await boss.work<object, RefundJobOutcome | null>(JOB_QUEUES.billingRefund, async ([job]) =>
    job === undefined ? null : runRefund(ctx, job.data),
  );
  await boss.work<object, ReconcileResult>(JOB_QUEUES.yookassaReconcilePending, () =>
    reconcilePending(ctx),
  );
  await boss.work<object, ReconcileResult>(JOB_QUEUES.yookassaReconcileDaily, () =>
    reconcileDaily(ctx),
  );
  await boss.work<object, ChargeResult>(JOB_QUEUES.billingChargeDue, () => runChargeDue(ctx));
  await boss.schedule(
    JOB_QUEUES.billingChargeDue,
    CHARGE_DUE_CRON,
    {},
    {
      tz: 'UTC',
      missed: 'once',
      ...SCHEDULE_OPTIONS,
    },
  );
  await boss.schedule(
    JOB_QUEUES.yookassaReconcilePending,
    RECONCILE_PENDING_CRON,
    {},
    {
      tz: 'UTC',
      missed: 'once',
      ...SCHEDULE_OPTIONS,
    },
  );
  await boss.schedule(
    JOB_QUEUES.yookassaReconcileDaily,
    RECONCILE_DAILY_CRON,
    {},
    {
      tz: 'UTC',
      missed: 'once',
      ...SCHEDULE_OPTIONS,
    },
  );
}
