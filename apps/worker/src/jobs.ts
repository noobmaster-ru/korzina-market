import type { PgBoss } from 'pg-boss';
import type { Logger } from './logger.ts';

export interface JobDeps {
  logger: Logger;
}

/**
 * Регистрация очередей, обработчиков (`boss.work`) и расписаний (`boss.schedule`) из PLAN §10.
 * На этапе 0 задач нет, здесь только точка подключения. Куда что добавлять:
 * - этап 1: `images.process` (1.2), `fx.fetch` (1.5);
 * - этап 4: `access.recompute` (4.3), `channel.invite` и `channel.kick` (4.5),
 *   `outbox.dispatch` и `bot.faq` (4.6);
 * - этап 5: `yookassa.process_event`, `yookassa.reconcile_pending`, `yookassa.reconcile_daily` (5.2),
 *   `billing.charge_due`, `billing.dunning` (5.3), `stars.reconcile` (5.4);
 * - `avatars.fetch` — этап [уточнить]: в чек-листе CLAUDE.md не указан.
 *
 * Очередь нужно создать (`boss.createQueue`) до `send`/`schedule`: в pg-boss 12 очереди явные.
 */
export async function registerJobs(_boss: PgBoss, _deps: JobDeps): Promise<void> {
  // Пока пусто: задачи появятся на этапах 1, 4 и 5.
}
