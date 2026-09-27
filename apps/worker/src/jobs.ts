import type { Database } from '@tema/db';
import type { PgBoss } from 'pg-boss';
import type { WorkerConfig } from './config.ts';
import { registerFxFetch } from './jobs/fx-fetch.ts';
import { registerImagesProcess } from './jobs/images-process.ts';
import type { Logger } from './logger.ts';

/** Всё, что нужно обработчикам задач. Конфиг — окружение worker (ключи imgproxy, S3 и т. п.). */
export interface JobDeps {
  readonly logger: Logger;
  readonly db: Database;
  readonly config: WorkerConfig;
}

/**
 * Регистрация очередей, обработчиков (`boss.work`) и расписаний (`boss.schedule`) из PLAN §10.
 * Каждая задача — свой модуль в ./jobs/ со своей функцией регистрации: так задачи наполняются
 * независимо, не трогая этот файл. Имена очередей и формы данных — `JOB_QUEUES` в @tema/db
 * (их же использует API, когда ставит задачу).
 * - этап 1: `images.process` (1.2) с очередью недоставленных `images.process.dead`,
 *   `fx.fetch` (1.5);
 * - этап 4: `access.recompute` (4.3), `channel.invite` и `channel.kick` (4.5),
 *   `outbox.dispatch` и `bot.faq` (4.6);
 * - этап 5: `yookassa.process_event`, `yookassa.reconcile_pending`, `yookassa.reconcile_daily` (5.2),
 *   `billing.charge_due`, `billing.dunning` (5.3), `stars.reconcile` (5.4);
 * - `avatars.fetch` — этап [уточнить]: в чек-листе CLAUDE.md не указан.
 *
 * Очередь нужно создать (`boss.createQueue`, идемпотентно) до `send`/`schedule`: в pg-boss 12
 * очереди явные.
 */
export async function registerJobs(boss: PgBoss, deps: JobDeps): Promise<void> {
  await registerImagesProcess(boss, deps);
  await registerFxFetch(boss, deps);
}
