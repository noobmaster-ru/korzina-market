import { JOB_QUEUES, type OutboxDispatchJob } from '@tema/db';
import { createS3Client } from '@tema/storage/s3';
import { createSendLimiter, type SendLimiter } from '@tema/telegram';
import type { Api } from 'grammy';
import type { JobResult, JobWithMetadata, PgBoss, Queue } from 'pg-boss';
import { type OutboxContext, type OutboxOutcome, runOutboxDispatch } from '../bot/outbox.ts';
import type { JobDeps } from '../jobs.ts';
import { attemptOf } from './images-process.ts';

/**
 * `outbox.dispatch` (PLAN §7.2, §7.3, §10; этап 4.6): все сообщения бота. Логика —
 * src/bot/outbox.ts.
 */

/**
 * Очередь с NOTIFY: постановка задачи будит worker сразу, ответ на апдейт не ждёт опроса
 * (pg-boss 12.34, `useListenNotify` в src/worker.ts). Повторы 5 с – 5 мин переживают сбой
 * ретранслятора и 429; попытка — рендер, лимитер (до 30 с) и запрос с загрузкой баннера.
 */
export const OUTBOX_QUEUE_OPTIONS = {
  notify: true,
  retryLimit: 8,
  retryDelay: 5,
  retryBackoff: true,
  retryDelayMax: 300,
  expireInSeconds: 90,
} as const satisfies Omit<Queue, 'name'>;

/**
 * Четыре сообщения одновременно, но одному пользователю — по одному: задачи идут в группе
 * `users.id` (`enqueueOutbox`), и порядок сообщений в чате — порядок постановки.
 *
 * Выборка одна: пачка до четырёх задач, а не четыре параллельных выборщика. Проверку группы
 * pg-boss делает в запросе выборки (`NOT EXISTS` активной задачи группы) без общей блокировки, и
 * два одновременных выборщика не видели незакоммиченную задачу друг друга: второй пропускал
 * занятую первую задачу пользователя и брал следующую — два сообщения одному пользователю уходили
 * одновременно, а то и не по порядку (ловил тест outbox-queue.test.ts). Внутри одной выборки
 * pg-boss оставляет не больше одной задачи группы — ту, у которой меньше id (uuidv7 из
 * `enqueueOutbox`, то есть первую поставленную). Это держится, пока worker один (§13.1).
 *
 * Исход — по каждой задаче (`perJobResults`): упавшая задача идёт на повтор одна, а отправленные
 * соседи по пачке не повторяются. Полная пачка — следующая выборка сразу (`burstWhenBatchFull`).
 *
 * Опрос раз в секунду и при NOTIFY: NOTIFY приходит только при создании задачи, а задача,
 * которая ждала предыдущее сообщение того же пользователя или паузу перед повтором, становится
 * доступной без него. С опросом по умолчанию (30 с при NOTIFY) второе сообщение пользователю
 * ушло бы через полминуты после первого (проверено тестом outbox-queue.test.ts).
 */
const WORK_OPTIONS = {
  includeMetadata: true,
  batchSize: 4,
  localConcurrency: 1,
  groupConcurrency: 1,
  perJobResults: true,
  burstWhenBatchFull: true,
  pollingIntervalSeconds: 1,
  notifyPollingIntervalSeconds: 1,
} as const;

/**
 * Срок одной попытки — меньше `expireInSeconds`: не уложившуюся пачку pg-boss валит целиком,
 * вместе с уже отправленными сообщениями соседей, а задача, превысившая свой срок, идёт на повтор
 * одна.
 */
export const OUTBOX_ATTEMPT_TIMEOUT_MS = (OUTBOX_QUEUE_OPTIONS.expireInSeconds - 10) * 1000;

export interface OutboxRegistrationOptions {
  /** Для тестов: подмена Bot API, лимитера, часов и срока попытки. */
  api?: Api;
  limiter?: SendLimiter;
  now?: () => Date;
  attemptTimeoutMs?: number;
}

/** Одна задача пачки: исход или ошибка для повтора pg-boss — не дольше `timeoutMs`. */
async function settleOutboxJob(
  ctx: OutboxContext,
  job: JobWithMetadata<OutboxDispatchJob>,
  timeoutMs: number,
): Promise<JobResult> {
  const deadline = new AbortController();
  const attempt = attemptOf(job);
  const signal =
    attempt.signal === undefined
      ? deadline.signal
      : AbortSignal.any([attempt.signal, deadline.signal]);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`outbox: попытка дольше ${timeoutMs} мс — повтор`);
      deadline.abort(error);
      reject(error);
    }, timeoutMs);
  });
  try {
    const output = await Promise.race([
      runOutboxDispatch(ctx, job.data, { ...attempt, signal }),
      timeout,
    ]);
    return { id: job.id, status: 'completed', output };
  } catch (error) {
    // Как исключение из обработчика: pg-boss повторит задачу (retryLimit, backoff).
    return { id: job.id, status: 'failed', output: error };
  } finally {
    clearTimeout(timer);
  }
}

export async function registerOutboxDispatch(
  boss: PgBoss,
  deps: JobDeps,
  options: OutboxRegistrationOptions = {},
): Promise<void> {
  const queue = JOB_QUEUES.outboxDispatch;
  const logger = deps.logger.child({ queue });
  await boss.createQueue(queue, OUTBOX_QUEUE_OPTIONS);
  await boss.updateQueue(queue, OUTBOX_QUEUE_OPTIONS);

  const { messaging, images } = deps.config;
  const api = options.api ?? deps.telegram?.api;
  const limiter =
    options.limiter ??
    (deps.valkey === undefined ? undefined : createSendLimiter({ store: deps.valkey }));
  if (messaging === undefined || api === undefined || limiter === undefined) {
    // Сообщения не теряются: ждут в очереди (retentionSeconds — 14 дней).
    logger.warn(
      { reason: deps.config.messagingDisabledReason },
      'outbox.dispatch выключен — сообщения бота ждут в очереди',
    );
    return;
  }
  if (images === undefined) {
    logger.warn('outbox.dispatch: S3 не настроен — баннеры не отправляются, сообщения текстом');
  }

  const ctx: OutboxContext = {
    db: deps.db,
    logger,
    api,
    limiter,
    s3: images === undefined ? undefined : createS3Client(images.s3),
    miniAppUrl: messaging.miniAppUrl,
    appDomain: messaging.appDomain,
    now: options.now ?? (() => new Date()),
  };
  const timeoutMs = options.attemptTimeoutMs ?? OUTBOX_ATTEMPT_TIMEOUT_MS;
  await boss.work<OutboxDispatchJob, OutboxOutcome, typeof WORK_OPTIONS>(
    queue,
    WORK_OPTIONS,
    (jobs) => Promise.all(jobs.map((job) => settleOutboxJob(ctx, job, timeoutMs))),
  );
}
