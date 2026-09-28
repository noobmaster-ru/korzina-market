import { type AvatarsCleanupJob, JOB_QUEUES } from '@tema/db';
import { createS3Client } from '@tema/storage/s3';
import type { PgBoss, SendOptions } from 'pg-boss';
import { type AvatarsCleanupResult, runAvatarsCleanup } from '../avatars/cleanup.ts';
import type { JobDeps } from '../jobs.ts';

/**
 * `avatars.cleanup` (PLAN §5.4 «Аватар», §10, этап 3.7): по расписанию разбирает очередь прежних
 * фото профиля (`avatar_cleanup`, её наполняет триггер БД) и удаляет их из S3; логика —
 * src/avatars/cleanup.ts.
 */

/** Каждые 10 минут: прежнее фото удаляем вскоре после смены, очередь почти всегда пуста. */
export const AVATARS_CLEANUP_CRON = '*/10 * * * *';

/**
 * Параметры задач по расписанию (как у fx.fetch: опции задачи применяются при каждом
 * `schedule`). Повторы 1–4 минуты закрывают сбой S3 до следующего запуска; попытка — до
 * `AVATARS_CLEANUP_BATCH` удалений.
 */
export const AVATARS_CLEANUP_JOB_OPTIONS = {
  retryLimit: 3,
  retryDelay: 60,
  retryBackoff: true,
  retryDelayMax: 300,
  expireInSeconds: 300,
} as const satisfies SendOptions;

export async function registerAvatarsCleanup(boss: PgBoss, deps: JobDeps): Promise<void> {
  const queue = JOB_QUEUES.avatarsCleanup;
  const logger = deps.logger.child({ queue });
  await boss.createQueue(queue);

  const { images } = deps.config;
  if (images === undefined) {
    // Удалять не из чего: ключи ждут в avatar_cleanup, пока worker не запустят с S3. Расписание
    // снимаем, чтобы задачи без обработчика не копились в очереди pg-boss.
    await boss.unschedule(queue);
    logger.warn(
      { reason: deps.config.imagesDisabledReason },
      'avatars.cleanup выключен — прежние фото ждут в очереди',
    );
    return;
  }

  const ctx = { db: deps.db, s3: createS3Client(images.s3), logger };
  await boss.work<AvatarsCleanupJob, AvatarsCleanupResult>(queue, async () =>
    runAvatarsCleanup(ctx),
  );
  // Upsert по (name, key): повторный старт обновляет расписание. missed: 'once' — после простоя
  // worker один запуск вместо пропущенных.
  await boss.schedule(
    queue,
    AVATARS_CLEANUP_CRON,
    {},
    { tz: 'UTC', missed: 'once', ...AVATARS_CLEANUP_JOB_OPTIONS },
  );
}
