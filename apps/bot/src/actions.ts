import {
  type Database,
  enqueueOutbox,
  JOB_QUEUES,
  kyselyJobExecutor,
  type OutboxKind,
  type PgBossSender,
} from '@tema/db';
import { resolveAccess } from '@tema/domain';
import type { ExternalId } from '@tema/platform';
import type { Logger } from './logger.ts';
import { startTrialIfNew } from './trial.ts';
import { type BotUserProfile, upsertBotUser } from './users.ts';

// Что бот делает по апдейтам (PLAN §7.1, §7.2, §7.4; этапы 4.4, 4.5). Сообщения бот не
// отправляет: ставит их в outbox, отправляет worker (решение заказчика 29.09.2026, §7.3). Здесь —
// данные пользователя, триал и постановка ответа в той же транзакции; вход в канал — задача
// worker на отзыв ссылки.

/** Ответы на кнопки и команды (§7.2): без учёта — на каждое нажатие свой ответ. */
export type BotReply = Extract<OutboxKind, 'b2' | 'support' | 'paysupport' | 'terms'>;

export interface BotActions {
  /** /start: B1 с началом триала, иначе статус (B2) или предложение оплатить (B4). */
  start(profile: BotUserProfile): Promise<void>;
  /** «👤 Профиль» — B2, «🆘 Тех поддержка», /paysupport, /terms. */
  reply(profile: BotUserProfile, reply: BotReply): Promise<void>;
  /** Пользователь заблокировал (`true`) или снова запустил (`false`) бота: `my_chat_member`. */
  setBlocked(externalId: ExternalId, blocked: boolean): Promise<void>;
  /** Вошли в закрытый канал по ссылке бота (`chat_member`, §7.4): отозвать её — `channel.revoke`. */
  channelJoined(join: ChannelJoin): Promise<void>;
  /**
   * Апдейт уже обрабатывали (§7.1): runner подтверждает offset следующим getUpdates, и после
   * аварийного рестарта Telegram присылает последнюю пачку снова.
   */
  seen(updateId: number): Promise<boolean>;
}

/** Часть Valkey для дедупликации: `SET … EX … NX`. Клиент iovalkey подходит как есть. */
export interface UpdateSeenStore {
  set(key: string, value: string, ex: 'EX', seconds: number, nx: 'NX'): Promise<'OK' | null>;
}

/** Вход в канал по ссылке бота: канал, ссылка и Telegram id вошедшего. */
export interface ChannelJoin {
  readonly chatId: ExternalId;
  readonly inviteLink: string;
  readonly usedBy: ExternalId;
}

export interface BotActionsDeps {
  readonly db: Database;
  readonly boss: PgBossSender;
  readonly valkey: UpdateSeenStore;
  readonly logger: Logger;
  readonly now: () => Date;
}

/** Сколько помнить обработанный апдейт: повторы приходят в первые минуты после рестарта. */
export const UPDATE_SEEN_TTL_S = 24 * 60 * 60;

export function createBotActions(deps: BotActionsDeps): BotActions {
  const { db, boss } = deps;

  const enqueueReply = (userId: string, kind: OutboxKind) =>
    db
      .transaction()
      .execute((trx) => enqueueOutbox(boss, trx, { user_id: userId, kind, priority: 'reply' }));

  return {
    async start(profile) {
      const now = deps.now();
      const user = await upsertBotUser(db, profile, { now, started: true });
      const trial = await startTrialIfNew({ db, boss, now: () => now }, user.userId);
      // B1 поставил старт триала в своей транзакции.
      if (trial.started) return;
      const row = await db
        .selectFrom('users')
        .select('trial_ends_at')
        .where('id', '=', user.userId)
        .executeTakeFirstOrThrow();
      // Подписки добавит этап 5.1 (B2 оплаченной подписки, кнопки оплаты при auto_renew).
      const access = resolveAccess({ trialEndsAt: row.trial_ends_at }, now);
      await enqueueReply(user.userId, access.hasAccess ? 'b2' : 'b4');
    },

    async reply(profile, reply) {
      const user = await upsertBotUser(db, profile, { now: deps.now(), started: false });
      await enqueueReply(user.userId, reply);
    },

    async setBlocked(externalId, blocked) {
      await db
        .updateTable('user_identities')
        .set({ bot_blocked_at: blocked ? deps.now() : null })
        .where('platform', '=', 'telegram')
        .where('external_id', '=', externalId)
        .where('bot_blocked_at', blocked ? 'is' : 'is not', null)
        .execute();
    },

    async channelJoined(join) {
      await boss.send(
        JOB_QUEUES.channelRevoke,
        { chat_id: join.chatId, invite_link: join.inviteLink, used_by: join.usedBy },
        { db: kyselyJobExecutor(db) },
      );
    },

    async seen(updateId) {
      try {
        const set = await deps.valkey.set(
          `tg:update:${updateId}`,
          '1',
          'EX',
          UPDATE_SEEN_TTL_S,
          'NX',
        );
        return set === null;
      } catch (err) {
        // Valkey недоступен — обрабатываем: повтор апдейта редок, а потерять /start хуже.
        deps.logger.warn({ err, updateId }, 'bot: дедупликация апдейтов недоступна');
        return false;
      }
    },
  };
}
