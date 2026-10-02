import type { Database } from '@tema/db';
import type { PgBoss } from 'pg-boss';
import type { WorkerConfig } from './config.ts';
import { registerAccessRecompute } from './jobs/access-recompute.ts';
import { registerAvatarsCleanup } from './jobs/avatars-cleanup.ts';
import { registerAvatarsFetch } from './jobs/avatars-fetch.ts';
import { registerBasket } from './jobs/basket.ts';
import { registerBillingRefund } from './jobs/billing.ts';
import { registerBotFaq } from './jobs/bot-faq.ts';
import { registerBotProfileSync } from './jobs/bot-profile-sync.ts';
import { registerChannel } from './jobs/channel.ts';
import { registerFxFetch } from './jobs/fx-fetch.ts';
import { registerImagesProcess } from './jobs/images-process.ts';
import { registerMarketplace } from './jobs/marketplace.ts';
import { registerOutboxDispatch } from './jobs/outbox-dispatch.ts';
import { registerStars } from './jobs/stars.ts';
import { registerYooKassa } from './jobs/yookassa.ts';
import type { Logger } from './logger.ts';
import type { WorkerTelegram } from './telegram.ts';
import type { Valkey } from './valkey.ts';

/** Всё, что нужно обработчикам задач. Конфиг — окружение worker (ключи imgproxy, S3 и т. п.). */
export interface JobDeps {
  readonly logger: Logger;
  readonly db: Database;
  readonly config: WorkerConfig;
  /** Bot API через ретранслятор (§13.2); `undefined` — BOT_TOKEN не задан. */
  readonly telegram: WorkerTelegram | undefined;
  /** Valkey: общий лимитер отправки (§7.3); `undefined` — сообщения бота выключены. */
  readonly valkey?: Valkey | undefined;
}

/**
 * Регистрация очередей, обработчиков (`boss.work`) и расписаний (`boss.schedule`) из PLAN §10.
 * Каждая задача — свой модуль в ./jobs/ со своей функцией регистрации: так задачи наполняются
 * независимо, не трогая этот файл. Имена очередей и формы данных — `JOB_QUEUES` в @tema/db
 * (их же использует API, когда ставит задачу).
 * - этап 1: `images.process` (1.2) с очередью недоставленных `images.process.dead`,
 *   `fx.fetch` (1.5);
 * - этап 4: `bot.profile_sync` (4.1), `access.recompute` (4.3), `channel.invite`,
 *   `channel.kick` и `channel.revoke` (4.5), `outbox.dispatch` и `bot.faq` (4.6);
 * - этап 5: `yookassa.create_link`, `yookassa.process_event`, `yookassa.reconcile_pending`,
 *   `yookassa.reconcile_daily`, `billing.refund` (5.2), `billing.charge_due` (5.3),
 *   `stars.process_event`, `stars.cancel`, `stars.reconcile` (5.4);
 * - этап 3.7: `avatars.fetch` — фото профиля Telegram в S3, `avatars.cleanup` — прежние фото
 *   из S3 (решение заказчика 28.09.2026).
 *
 * Очередь нужно создать (`boss.createQueue`, идемпотентно) до `send`/`schedule`: в pg-boss 12
 * очереди явные.
 */
export async function registerJobs(boss: PgBoss, deps: JobDeps): Promise<void> {
  await registerMarketplace(boss, deps);
  await registerBasket(boss, deps);
  await registerImagesProcess(boss, deps);
  await registerFxFetch(boss, deps);
  await registerAvatarsFetch(boss, deps);
  await registerAvatarsCleanup(boss, deps);
  await registerBotProfileSync(boss, deps);
  await registerOutboxDispatch(boss, deps);
  await registerBotFaq(boss, deps);
  // Очереди канала — до access.recompute: он ставит в них задачи.
  await registerChannel(boss, deps);
  await registerAccessRecompute(boss, deps);
  // Очереди возвратов и Stars — до ЮKassa: оплата ставит в них задачи (дубль, конфликт).
  await registerBillingRefund(boss, deps);
  await registerStars(boss, deps);
  await registerYooKassa(boss, deps);
}
