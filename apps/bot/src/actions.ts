import { randomUUID } from 'node:crypto';
import {
  checkoutDataReady,
  type Database,
  enqueueOutbox,
  JOB_QUEUES,
  kyselyJobExecutor,
  loadAccessSources,
  type OutboxKind,
  type PgBossSender,
} from '@tema/db';
import { hasRenewingSubscription, resolveAccess } from '@tema/domain';
import type { ExternalId } from '@tema/platform';
import type { Logger } from './logger.ts';
import { type BotUserProfile, upsertBotUser } from './users.ts';

// Что бот делает по апдейтам (PLAN §7.1, §7.2, §7.4; этапы 4.4, 4.5). Сообщения бот не
// отправляет: ставит их в outbox, отправляет worker (решение заказчика 29.09.2026, §7.3). Здесь —
// данные пользователя, триал и постановка ответа в той же транзакции; вход в канал — задача
// worker на отзыв ссылки.

/** Ответы на кнопки и команды (§7.2): без учёта — на каждое нажатие свой ответ. */
export type BotReply = Extract<OutboxKind, 'b2' | 'support' | 'paysupport' | 'terms'>;

/**
 * Итог кнопки оплаты картой (§7.2, §8.3 п. 3–4): `link` — worker создаст платёж и пришлёт B5,
 * `b4a` — нужна форма данных для чека, `b2` — подписка с автопродлением уже есть (защита от
 * двойной оплаты), `disabled` — оплата картой в боте выключена флагом (§8.2), `busy` — кнопку
 * нажали только что (ссылка уже готовится).
 */
export type PayOutcome = 'link' | 'b4a' | 'b2' | 'disabled' | 'busy';

/** `pre_checkout_query` Stars (§8.4 п. 2): кто платит, по какому счёту и сколько. */
export interface StarsPreCheckout {
  readonly externalId: ExternalId;
  readonly payload: string;
  readonly currency: string;
  readonly totalAmount: number;
}

export type PreCheckoutAnswer =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string };

/**
 * Отказ в оплате звёздами — Telegram покажет текст в окне оплаты (до 255 символов). Наши
 * заглушки (TEXTS.md, «Наши тексты бота»).
 */
export const PRE_CHECKOUT_ERRORS = {
  foreign: 'Счёт выписан на другой аккаунт. Откройте оплату заново из приложения или бота.',
  disabled: 'Оплата доступна только банковской картой.',
  price: 'Цена изменилась. Откройте оплату заново.',
  subscribed: 'У вас уже есть подписка с автопродлением.',
  parallel: 'Оплата уже идёт — дождитесь её завершения.',
  failed: 'Не удалось проверить оплату. Попробуйте ещё раз.',
} as const;

/** Апдейт Stars для worker (§8.4 п. 3–5): оплата, возврат, смена состояния подписки. */
export interface StarsUpdate {
  readonly event:
    | 'successful_payment'
    | 'refunded_payment'
    | 'subscription.canceled'
    | 'subscription.active'
    | 'subscription.failed';
  readonly externalId: ExternalId;
  /** Оплата и возврат — `telegram_payment_charge_id`; подписка — `invoice_payload`. */
  readonly objectId: string;
  readonly payload: object;
}

/** Резерв счёта Stars (`payments.status = pre_checkout`) — 10 минут (§8.4 п. 2). */
export const PRE_CHECKOUT_TTL_MS = 10 * 60_000;

export interface BotActions {
  /** /start: статус (B2) оплаченного доступа или предложение оплатить (B4). */
  start(profile: BotUserProfile): Promise<void>;
  /** «👤 Профиль» — B2, «🆘 Тех поддержка», /paysupport, /terms. */
  reply(profile: BotUserProfile, reply: BotReply): Promise<void>;
  /** «Оплата РФ картой» под B4 (§7.2): B5 (через worker), B4a или B2. */
  payCard(profile: BotUserProfile): Promise<PayOutcome>;
  /**
   * «🔁 Обновить ссылку» под B5 (§8.3 п. 4): новый платёж вместо прежнего. `messageId` — само
   * сообщение B5: новая ссылка встанет в него (решение заказчика 30.09.2026).
   */
  payRefresh(profile: BotUserProfile, paymentId: string, messageId?: string): Promise<PayOutcome>;
  /** `pre_checkout_query` Stars: ответ не позже 10 с, без очереди (§8.4 п. 2). */
  preCheckout(query: StarsPreCheckout): Promise<PreCheckoutAnswer>;
  /** Оплата, возврат, состояние подписки Stars — в `webhook_events` и задачу worker. */
  starsUpdate(update: StarsUpdate): Promise<void>;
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

/** Кнопки оплаты — не чаще раза в столько секунд на пользователя (§8.3 п. 4: rate limit). */
export const PAY_BUTTON_COOLDOWN_S = 5;

export function createBotActions(deps: BotActionsDeps): BotActions {
  const { db, boss } = deps;

  const enqueueReply = (userId: string, kind: OutboxKind) =>
    db
      .transaction()
      .execute((trx) => enqueueOutbox(boss, trx, { user_id: userId, kind, priority: 'reply' }));

  /**
   * Кнопку оплаты нажали только что — ссылка уже готовится. Valkey недоступен — пропускаем:
   * второй платёж не страшен, дубль вернётся (§8.3 п. 8).
   */
  const payCooldown = async (userId: string): Promise<boolean> => {
    try {
      const set = await deps.valkey.set(
        `pay:button:${userId}`,
        '1',
        'EX',
        PAY_BUTTON_COOLDOWN_S,
        'NX',
      );
      return set === null;
    } catch (err) {
      deps.logger.warn({ err }, 'bot: лимит кнопок оплаты недоступен');
      return false;
    }
  };

  /** Проверки кнопки оплаты; `null` — можно создавать платёж. */
  const payPrecheck = async (userId: string, now: Date): Promise<PayOutcome | null> => {
    const settings = await db
      .selectFrom('app_settings')
      .select('yookassa_enabled_in_bot')
      .executeTakeFirstOrThrow();
    if (!settings.yookassa_enabled_in_bot) return 'disabled';
    const sources = await loadAccessSources(db, userId);
    if (sources !== undefined && hasRenewingSubscription(sources.subscriptions, now)) {
      await enqueueReply(userId, 'b2');
      return 'b2';
    }
    if (!(await checkoutDataReady(db, userId))) {
      await enqueueReply(userId, 'b4a');
      return 'b4a';
    }
    return null;
  };

  /**
   * Строка платежа (`creating`, §8.3 п. 2) и задача worker — одной транзакцией: worker создаст
   * платёж ЮKassa с ключом строки и пришлёт B5. С `supersedes` — прежний платёж получает
   * `superseded_by` (цепочка для дублей, §8.3 п. 8); с `editMessageId` B5 правится, а не
   * приходит заново.
   */
  const queueLink = async (userId: string, supersedes?: string, editMessageId?: string) => {
    await db.transaction().execute(async (trx) => {
      const plan = await trx
        .selectFrom('plans')
        .select('price_rub')
        .where('is_active', '=', true)
        .executeTakeFirstOrThrow();
      const row = await trx
        .insertInto('payments')
        .values({
          user_id: userId,
          provider: 'yookassa',
          kind: 'initial',
          amount: plan.price_rub,
          currency: 'RUB',
          status: 'creating',
          idempotence_key: `bot-${randomUUID()}`,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      if (supersedes !== undefined) {
        await trx
          .updateTable('payments')
          .set({ superseded_by: row.id })
          .where('id', '=', supersedes)
          .where('superseded_by', 'is', null)
          .execute();
      }
      await boss.send(
        JOB_QUEUES.yookassaCreateLink,
        {
          payment_id: row.id,
          ...(supersedes === undefined ? {} : { supersedes }),
          ...(editMessageId === undefined ? {} : { edit_message_id: editMessageId }),
        },
        { db: kyselyJobExecutor(trx) },
      );
    });
  };

  return {
    async start(profile) {
      const now = deps.now();
      const user = await upsertBotUser(db, profile, { now, started: true });
      // PLAN §19 п. 65: бесплатный доступ не выдаётся даже при старом trial_days > 0.
      await db.transaction().execute(async (trx) => {
        const sources = await loadAccessSources(trx, user.userId, { lock: true });
        const access = sources === undefined ? undefined : resolveAccess(sources, now);
        await enqueueOutbox(boss, trx, {
          user_id: user.userId,
          kind: access?.hasAccess === true ? 'b2' : 'b4',
          priority: 'reply',
        });
        // FAQ сохраняется без привязки к бесплатному доступу, в одной транзакции с ответом.
        const faq = await trx
          .selectFrom('users')
          .select('faq_sent_at')
          .where('id', '=', user.userId)
          .executeTakeFirstOrThrow();
        if (faq.faq_sent_at === null) {
          const settings = await trx
            .selectFrom('app_settings')
            .select('faq_delay_s')
            .executeTakeFirstOrThrow();
          await boss.send(
            JOB_QUEUES.botFaq,
            { user_id: user.userId },
            {
              db: kyselyJobExecutor(trx),
              startAfter: settings.faq_delay_s,
              singletonKey: `faq:${user.userId}`,
            },
          );
        }
      });
    },

    async reply(profile, reply) {
      const user = await upsertBotUser(db, profile, { now: deps.now(), started: false });
      await enqueueReply(user.userId, reply);
    },

    async payCard(profile) {
      const now = deps.now();
      const user = await upsertBotUser(db, profile, { now, started: false });
      if (await payCooldown(user.userId)) return 'busy';
      const blocked = await payPrecheck(user.userId, now);
      if (blocked !== null) return blocked;
      await queueLink(user.userId);
      return 'link';
    },

    async preCheckout() {
      // Включая старые счета и продления: оплата только картой (PLAN §19 п. 60).
      return { ok: false, error: PRE_CHECKOUT_ERRORS.disabled };
    },

    async starsUpdate(update) {
      await db.transaction().execute(async (trx) => {
        const event = await trx
          .insertInto('webhook_events')
          .values({
            provider: 'stars',
            event: update.event,
            object_id: update.objectId,
            payload: JSON.stringify({ from_id: update.externalId, ...update.payload }),
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await boss.send(
          JOB_QUEUES.starsProcessEvent,
          { event_id: event.id },
          { db: kyselyJobExecutor(trx) },
        );
      });
    },

    async payRefresh(profile, paymentId, messageId) {
      const now = deps.now();
      const user = await upsertBotUser(db, profile, { now, started: false });
      if (await payCooldown(user.userId)) return 'busy';
      const blocked = await payPrecheck(user.userId, now);
      if (blocked !== null) return blocked;
      const previous = await db
        .selectFrom('payments')
        .select(['id', 'status'])
        .where('id', '=', paymentId)
        .where('user_id', '=', user.userId)
        .where('provider', '=', 'yookassa')
        .executeTakeFirst();
      // Прежний платёж уже оплачен — подписка есть, ссылка не нужна (§8.3 п. 4).
      if (
        previous !== undefined &&
        ['succeeded', 'duplicate', 'refunded'].includes(previous.status)
      ) {
        await enqueueReply(user.userId, 'b2');
        return 'b2';
      }
      await queueLink(user.userId, previous?.id, messageId);
      return 'link';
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
