import { JOB_QUEUES } from '@tema/db';
import type { PaymentProvider } from '@tema/platform';
import { starsProvider } from '@tema/telegram/bot-api';
import type { Api } from 'grammy';
import type { PgBoss, Queue } from 'pg-boss';
import {
  reconcileStars,
  runStarsCancel,
  runStarsProcessEvent,
  type StarsApiContext,
  type StarsCancelOutcome,
  type StarsContext,
  type StarsEventOutcome,
  type StarsReconcileResult,
} from '../billing/stars.ts';
import type { JobDeps } from '../jobs.ts';

/**
 * Задачи Telegram Stars (PLAN §8.4, §10; этап 5.4). Логика — src/billing/stars.ts. Очереди
 * создаются всегда: `stars.process_event` ставит бот, `stars.cancel` — API («Отменить
 * подписку») и оплата при конфликте провайдеров. Апдейты применяются и без Bot API; отмене
 * продления и сверке он нужен — без BOT_TOKEN они ждут в очереди.
 */

/** Сверка — ночью по Москве, после суточной сверки ЮKassa (03:45 МСК = 00:45 UTC). */
export const STARS_RECONCILE_CRON = '45 0 * * *';

export const STARS_QUEUE_OPTIONS = {
  // Апдейт: повторы до суток — БД или оплата, которую апдейт обогнал; дальше — сверка.
  [JOB_QUEUES.starsProcessEvent]: {
    retryLimit: 30,
    retryDelay: 10,
    retryBackoff: true,
    retryDelayMax: 3600,
    expireInSeconds: 120,
    notify: true,
  },
  // Отмена у Telegram: повторы — сбой сети или ретранслятора (отказ Telegram не повторяем).
  [JOB_QUEUES.starsCancel]: {
    retryLimit: 20,
    retryDelay: 30,
    retryBackoff: true,
    retryDelayMax: 3600,
    expireInSeconds: 120,
    notify: true,
  },
  [JOB_QUEUES.starsReconcile]: { retryLimit: 3, retryDelay: 600, expireInSeconds: 1800 },
} as const satisfies Record<string, Omit<Queue, 'name'>>;

export interface StarsRegistrationOptions {
  /** Для тестов: Bot API без сети и часы. */
  readonly api?: Api;
  readonly now?: () => Date;
}

export async function registerStars(
  boss: PgBoss,
  deps: JobDeps,
  options: StarsRegistrationOptions = {},
): Promise<void> {
  for (const [queue, queueOptions] of Object.entries(STARS_QUEUE_OPTIONS)) {
    await boss.createQueue(queue, queueOptions);
    await boss.updateQueue(queue, queueOptions);
  }
  // Последствия оплаты и возврата (сообщения, канал): createQueue идемпотентен.
  for (const target of [
    JOB_QUEUES.outboxDispatch,
    JOB_QUEUES.channelInvite,
    JOB_QUEUES.channelKick,
  ]) {
    await boss.createQueue(target);
  }
  const logger = deps.logger.child({ component: 'stars' });
  const ctx: StarsContext = {
    db: deps.db,
    boss,
    logger,
    now: options.now ?? (() => new Date()),
    channelEnabled: deps.config.channel !== undefined,
  };
  await boss.work<object, StarsEventOutcome | null>(JOB_QUEUES.starsProcessEvent, async ([job]) =>
    job === undefined ? null : runStarsProcessEvent(ctx, job.data),
  );

  const api = options.api ?? deps.telegram?.api;
  if (api === undefined) {
    logger.warn('stars: нет Bot API (BOT_TOKEN) — отмена продления и сверка ждут в очереди');
    return;
  }
  const provider: PaymentProvider = starsProvider(api);
  const apiCtx: StarsApiContext = { ...ctx, provider, api };
  await boss.work<object, StarsCancelOutcome | null>(JOB_QUEUES.starsCancel, async ([job]) =>
    job === undefined ? null : runStarsCancel(apiCtx, job.data),
  );
  await boss.work<object, StarsReconcileResult>(JOB_QUEUES.starsReconcile, () =>
    reconcileStars(apiCtx),
  );
  await boss.schedule(
    JOB_QUEUES.starsReconcile,
    STARS_RECONCILE_CRON,
    {},
    { tz: 'UTC', missed: 'once', retryLimit: 1 },
  );
}
