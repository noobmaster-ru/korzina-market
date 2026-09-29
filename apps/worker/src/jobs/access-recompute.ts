import { type AccessRecomputeJob, JOB_QUEUES } from '@tema/db';
import type { PgBoss, Queue, SendOptions } from 'pg-boss';
import { z } from 'zod';
import {
  type AccessTransition,
  type RecomputeContext,
  recomputeUserAccess,
  sweepAccess,
} from '../access/recompute.ts';
import type { JobDeps } from '../jobs.ts';

/**
 * `access.recompute` (PLAN §8.1, §10; этапы 4.3, 4.5): переходы `users.access_state` и их
 * последствия — B4 и задачи канала. Логика — src/access/recompute.ts.
 */

/** Раз в 5 минут (§10): доступ кончается по времени, без события. */
export const ACCESS_RECOMPUTE_CRON = '*/5 * * * *';

/** Повторы 30 с – 5 мин; попытка — до `SWEEP_BATCH` транзакций. */
export const ACCESS_RECOMPUTE_QUEUE_OPTIONS = {
  retryLimit: 5,
  retryDelay: 30,
  retryBackoff: true,
  retryDelayMax: 300,
  expireInSeconds: 240,
} as const satisfies Omit<Queue, 'name'>;

const SCHEDULE_OPTIONS = {
  retryLimit: 1,
  expireInSeconds: 240,
} as const satisfies SendOptions;

const jobSchema = z.object({ user_id: z.uuid().optional() });

export type AccessRecomputeOutcome =
  | { readonly status: 'user'; readonly transition: AccessTransition | null }
  | { readonly status: 'sweep'; readonly changed: number }
  | { readonly status: 'failed'; readonly reason: 'invalid_job' };

export interface AccessRecomputeRegistrationOptions {
  /** Для тестов: часы. */
  now?: () => Date;
}

export async function registerAccessRecompute(
  boss: PgBoss,
  deps: JobDeps,
  options: AccessRecomputeRegistrationOptions = {},
): Promise<void> {
  const queue = JOB_QUEUES.accessRecompute;
  const logger = deps.logger.child({ queue });
  await boss.createQueue(queue, ACCESS_RECOMPUTE_QUEUE_OPTIONS);
  await boss.updateQueue(queue, ACCESS_RECOMPUTE_QUEUE_OPTIONS);
  // Очереди последствий перехода (B4, канал) — на случай, если их регистрация ещё впереди:
  // createQueue идемпотентен, настройки задаёт их собственная регистрация.
  for (const target of [
    JOB_QUEUES.outboxDispatch,
    JOB_QUEUES.channelInvite,
    JOB_QUEUES.channelKick,
  ]) {
    await boss.createQueue(target);
  }
  const ctx: RecomputeContext = {
    db: deps.db,
    boss,
    logger,
    now: options.now ?? (() => new Date()),
  };
  await boss.work<AccessRecomputeJob, AccessRecomputeOutcome | null>(queue, async ([job]) => {
    if (job === undefined) return null;
    const parsed = jobSchema.safeParse(job.data);
    if (!parsed.success) {
      logger.error({ issues: parsed.error.issues }, 'access.recompute: неверные данные задачи');
      return { status: 'failed', reason: 'invalid_job' };
    }
    const userId = parsed.data.user_id;
    if (userId === undefined) return { status: 'sweep', ...(await sweepAccess(ctx)) };
    return { status: 'user', transition: await recomputeUserAccess(ctx, userId) };
  });
  // missed: 'once' — после простоя worker один обход вместо пропущенных.
  await boss.schedule(
    queue,
    ACCESS_RECOMPUTE_CRON,
    {},
    { tz: 'UTC', missed: 'once', ...SCHEDULE_OPTIONS },
  );
}
