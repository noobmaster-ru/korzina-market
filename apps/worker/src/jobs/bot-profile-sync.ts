import { type BotProfileSyncJob, JOB_QUEUES } from '@tema/db';
import type { PgBoss, Queue, SendOptions } from 'pg-boss';
import {
  type BotProfileApi,
  botProfileApi,
  type ProfileSyncResult,
  runProfileSync,
} from '../bot/profile.ts';
import type { JobDeps } from '../jobs.ts';

/**
 * `bot.profile_sync` (PLAN §5.2, §7.1, этап 4.1): профиль бота в Telegram — описание, короткое
 * описание, команды, кнопка меню с URL текущей сборки. Логика — src/bot/profile.ts.
 */

/** Раз в сутки: число поставщиков в описании («400+») растёт вместе с каталогом. */
export const BOT_PROFILE_SYNC_CRON = '0 3 * * *';

/**
 * Одна задача в очереди и одна в работе: правки профиля подряд и старт worker не множат запросы
 * к Telegram. Политику задаёт только `createQueue` новой очереди — менять её нельзя.
 */
export const BOT_PROFILE_SYNC_QUEUE = { policy: 'stately' } as const satisfies Omit<Queue, 'name'>;

/** Повторы 1–8 минут переживают сбой ретранслятора; сначала читаем поля, пишем только изменённые. */
export const BOT_PROFILE_SYNC_JOB_OPTIONS = {
  retryLimit: 5,
  retryDelay: 60,
  retryBackoff: true,
  retryDelayMax: 480,
  expireInSeconds: 120,
} as const satisfies SendOptions;

export interface BotProfileSyncRegistrationOptions {
  /** Для тестов: подмена Bot API и URL Mini App. */
  api?: BotProfileApi;
  miniAppUrl?: string;
}

export async function registerBotProfileSync(
  boss: PgBoss,
  deps: JobDeps,
  options: BotProfileSyncRegistrationOptions = {},
): Promise<void> {
  const queue = JOB_QUEUES.botProfileSync;
  const logger = deps.logger.child({ queue });
  await boss.createQueue(queue, BOT_PROFILE_SYNC_QUEUE);

  const miniAppUrl = options.miniAppUrl ?? deps.config.telegram?.profileSync?.miniAppUrl;
  const api =
    options.api ?? (deps.telegram === undefined ? undefined : botProfileApi(deps.telegram.api));
  if (miniAppUrl === undefined || api === undefined) {
    // Правки из админки ждут в очереди; расписание снимаем, чтобы задачи не копились.
    await boss.unschedule(queue);
    logger.info('bot.profile_sync выключен (BOT_PROFILE_SYNC не true) — профиль бота не трогаем');
    return;
  }

  await boss.work<BotProfileSyncJob, ProfileSyncResult>(queue, async () =>
    runProfileSync({
      db: deps.db,
      api,
      logger,
      miniAppUrl,
      ...(deps.config.channel ? { channelId: deps.config.channel.chatId } : {}),
    }),
  );
  await boss.schedule(
    queue,
    BOT_PROFILE_SYNC_CRON,
    {},
    { tz: 'UTC', missed: 'once', ...BOT_PROFILE_SYNC_JOB_OPTIONS },
  );
  // Релиз: новая сборка — новый `?v=<build>` у кнопки меню (§5.2).
  await boss.send(queue, {}, BOT_PROFILE_SYNC_JOB_OPTIONS);
}
