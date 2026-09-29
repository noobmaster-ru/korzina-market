import { type BotFaqJob, JOB_QUEUES } from '@tema/db';
import type { PgBoss, Queue } from 'pg-boss';
import { type BotFaqOutcome, runBotFaq } from '../bot/faq.ts';
import type { JobDeps } from '../jobs.ts';

/**
 * `bot.faq` (PLAN §7.2 B3, §10; этап 4.6): через `app_settings.faq_delay_s` после старта триала
 * ставит B3 в outbox, один раз на пользователя. Логика — src/bot/faq.ts.
 */

/** Повторы 1–8 минут: задача — одна транзакция в БД. */
export const BOT_FAQ_QUEUE_OPTIONS = {
  retryLimit: 5,
  retryDelay: 60,
  retryBackoff: true,
  retryDelayMax: 480,
  expireInSeconds: 60,
} as const satisfies Omit<Queue, 'name'>;

export interface BotFaqRegistrationOptions {
  /** Для тестов: часы. */
  now?: () => Date;
}

export async function registerBotFaq(
  boss: PgBoss,
  deps: JobDeps,
  options: BotFaqRegistrationOptions = {},
): Promise<void> {
  const queue = JOB_QUEUES.botFaq;
  const logger = deps.logger.child({ queue });
  await boss.createQueue(queue, BOT_FAQ_QUEUE_OPTIONS);
  await boss.updateQueue(queue, BOT_FAQ_QUEUE_OPTIONS);
  const ctx = { db: deps.db, boss, logger, now: options.now ?? (() => new Date()) };
  await boss.work<BotFaqJob, BotFaqOutcome | null>(queue, async ([job]) =>
    job === undefined ? null : runBotFaq(ctx, job.data),
  );
}
