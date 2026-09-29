import {
  type ChannelInviteJob,
  type ChannelKickJob,
  type ChannelRevokeJob,
  JOB_QUEUES,
} from '@tema/db';
import type { ExternalId } from '@tema/platform';
import { telegramMessenger } from '@tema/telegram/bot-api';
import type { PgBoss, Queue } from 'pg-boss';
import type { ChannelApi, ChannelContext } from '../channel/context.ts';
import { type ChannelInviteOutcome, runChannelInvite } from '../channel/invite.ts';
import { type ChannelKickOutcome, runChannelKick } from '../channel/kick.ts';
import { type ChannelRevokeOutcome, runChannelRevoke } from '../channel/revoke.ts';
import { checkChannelRights } from '../channel/rights.ts';
import type { JobDeps } from '../jobs.ts';

/**
 * Закрытый канал (PLAN §7.4, §10; этап 4.5): `channel.invite`, `channel.kick`, `channel.revoke`.
 * Логика — src/channel/. Очереди создаются всегда: их ставят бот (старт триала, вход в канал)
 * и access.recompute. Без канала (TG_CHANNEL_ID) обработчиков нет — задачи ждут в очереди
 * (retentionSeconds — 14 дней) и выполнятся, когда канал зададут.
 */

/**
 * Повторы от 30 с до часа, ≈ 4 часа в сумме: переживают сбой ретранслятора и снятые права
 * бота, пока их не вернут (ошибка прав — в лог при старте). Попытка — транзакция и 2–3 запроса
 * к Bot API. Ссылку и отзыв ждут сразу (NOTIFY), удаление по окончании доступа — нет.
 */
const RETRIES = {
  retryLimit: 10,
  retryDelay: 30,
  retryBackoff: true,
  retryDelayMax: 3600,
  expireInSeconds: 120,
} as const;

export const CHANNEL_QUEUE_OPTIONS = {
  [JOB_QUEUES.channelInvite]: { ...RETRIES, notify: true },
  [JOB_QUEUES.channelKick]: RETRIES,
  [JOB_QUEUES.channelRevoke]: { ...RETRIES, notify: true },
} as const satisfies Record<string, Omit<Queue, 'name'>>;

export interface ChannelRegistrationOptions {
  /** Для тестов: подмена методов канала, id канала и часов. */
  channel?: ChannelApi;
  chatId?: ExternalId;
  now?: () => Date;
  /** Для тестов: дождаться проверки прав бота (в проде идёт фоном, старт её не ждёт). */
  onRightsChecked?: () => void;
}

export async function registerChannel(
  boss: PgBoss,
  deps: JobDeps,
  options: ChannelRegistrationOptions = {},
): Promise<void> {
  for (const [queue, queueOptions] of Object.entries(CHANNEL_QUEUE_OPTIONS)) {
    await boss.createQueue(queue, queueOptions);
    await boss.updateQueue(queue, queueOptions);
  }
  const logger = deps.logger.child({ component: 'channel' });
  const chatId = options.chatId ?? deps.config.channel?.chatId;
  const channel =
    options.channel ??
    (deps.telegram === undefined ? undefined : telegramMessenger(deps.telegram.api));
  if (chatId === undefined || channel === undefined) {
    logger.warn(
      { reason: deps.config.channelDisabledReason },
      'channel: закрытый канал выключен — задачи канала ждут в очереди',
    );
    return;
  }

  const ctx: ChannelContext = {
    db: deps.db,
    boss,
    channel,
    chatId,
    logger,
    now: options.now ?? (() => new Date()),
  };
  await boss.work<ChannelInviteJob, ChannelInviteOutcome | null>(
    JOB_QUEUES.channelInvite,
    async ([job]) => (job === undefined ? null : runChannelInvite(ctx, job.data)),
  );
  await boss.work<ChannelKickJob, ChannelKickOutcome | null>(
    JOB_QUEUES.channelKick,
    async ([job]) => (job === undefined ? null : runChannelKick(ctx, job.data)),
  );
  await boss.work<ChannelRevokeJob, ChannelRevokeOutcome | null>(
    JOB_QUEUES.channelRevoke,
    async ([job]) => (job === undefined ? null : runChannelRevoke(ctx, job.data)),
  );
  // Запрос к Telegram через ретранслятор: старт worker его не ждёт.
  void checkChannelRights(channel, chatId, logger).finally(() => options.onRightsChecked?.());
}
