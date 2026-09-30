import { sequentialize } from '@grammyjs/runner';
import { type ExternalId, toExternalId } from '@tema/platform';
import { BOT_CALLBACKS, parsePayRefresh } from '@tema/telegram';
import { isMemberStatus } from '@tema/telegram/bot-api';
import { type ApiClientOptions, Bot, type Context } from 'grammy';
import type { ChatMember, User, UserFromGetMe } from 'grammy/types';
import {
  type BotActions,
  type PayOutcome,
  PRE_CHECKOUT_ERRORS,
  type PreCheckoutAnswer,
} from './actions.ts';
import type { Logger } from './logger.ts';
import { createRetryTransformer } from './transformers.ts';
import type { BotUserProfile } from './users.ts';

/**
 * Типы апдейтов, которые запрашивает бот (§7.1). Список передаётся в каждом `getUpdates`:
 * без него Telegram не присылает `chat_member`. `pre_checkout_query` и `subscription` — Stars (§8.4).
 */
export const ALLOWED_UPDATES = [
  'message',
  'callback_query',
  'chat_member',
  'my_chat_member',
  'chat_join_request',
  'pre_checkout_query',
  'subscription',
] as const;

/**
 * Ключ `sequentialize` — `chat.id` (§7.1): апдейты одного чата обрабатываются строго по
 * очереди, поэтому двойной `/start` не запустит два триала параллельно. Апдейты без чата
 * (например, `pre_checkout_query`) не упорядочиваем: от них защищает advisory lock (§8.4).
 */
export function sequentializeKey(ctx: Context): string | undefined {
  return ctx.chat === undefined ? undefined : String(ctx.chat.id);
}

/**
 * Подсказка на кнопке оплаты (всплывает над чатом): оплата выключена флагом или ссылку уже
 * готовят (двойное нажатие). Наши заглушки (TEXTS.md, «Наши тексты бота»).
 */
export const PAY_ANSWERS = {
  disabled: 'Оплата картой временно недоступна',
  busy: 'Ссылка уже готовится…',
} as const;

function payAnswer(outcome: PayOutcome): { text?: string } {
  return outcome === 'disabled' || outcome === 'busy' ? { text: PAY_ANSWERS[outcome] } : {};
}

export interface CreateBotOptions {
  readonly token: string;
  readonly logger: Logger;
  /** Что бот делает по апдейтам: данные и задачи outbox (actions.ts). */
  readonly actions: BotActions;
  /** Закрытый канал (TG_CHANNEL_ID, §7.4); `undefined` — апдейты каналов не обрабатываем. */
  readonly channelId?: ExternalId | undefined;
  /** Транспорт из `createBotApiTransport`: корень из пула и секрет ретранслятора. */
  readonly client?: ApiClientOptions;
  /** Готовый ответ getMe — только для тестов; в проде его запрашивает `bot.init()`. */
  readonly botInfo?: UserFromGetMe;
}

/** Профиль пользователя из апдейта (§4.1): Telegram id — только в `user_identities`. */
export function profileOf(from: User): BotUserProfile {
  return {
    platform: 'telegram',
    externalId: toExternalId(from.id),
    username: from.username ?? null,
    firstName: from.first_name,
    lastName: from.last_name ?? null,
    languageCode: from.language_code ?? null,
  };
}

/** Права бота в канале для лога: у владельца — все, у не администратора — никаких. */
function channelRightsOf(member: ChatMember) {
  if (member.status === 'creator') return { canInviteUsers: true, canRestrictMembers: true };
  if (member.status === 'administrator') {
    return {
      canInviteUsers: member.can_invite_users,
      canRestrictMembers: member.can_restrict_members,
    };
  }
  return { canInviteUsers: false, canRestrictMembers: false };
}

/**
 * Сценарии бота (PLAN §7.1, §7.2, §7.4; этапы 4.4, 4.5). Сообщения B1–B4 и ответы на кнопки и
 * команды отправляет worker (outbox, §7.3): обработчики только меняют данные и ставят задачу.
 * Сам бот отвечает Telegram лишь на callback — `answerCallbackQuery` снимает «часики» с кнопки
 * сразу. Закрытый канал — тоже через worker: вход по ссылке бота ставит отзыв ссылки.
 */
export function createBot(options: CreateBotOptions): Bot {
  const { logger, actions } = options;
  const bot = new Bot(options.token, {
    ...(options.client === undefined ? {} : { client: options.client }),
    ...(options.botInfo === undefined ? {} : { botInfo: options.botInfo }),
  });
  bot.api.config.use(createRetryTransformer());

  // Дедупликация по update_id (§7.1) — раньше всего: повтор апдейта после аварийного рестарта
  // не должен дойти до обработчиков.
  bot.use(async (ctx, next) => {
    if (await actions.seen(ctx.update.update_id)) {
      logger.info({ update_id: ctx.update.update_id }, 'bot: апдейт уже обработан — пропуск');
      return;
    }
    await next();
  });
  bot.use(sequentialize(sequentializeKey));

  // B1–B4 живут в личном чате (§7.2); /start в группах и каналах не обрабатываем.
  const direct = bot.chatType('private');
  direct.command('start', (ctx) => actions.start(profileOf(ctx.from)));
  direct.command('paysupport', (ctx) => actions.reply(profileOf(ctx.from), 'paysupport'));
  direct.command('terms', (ctx) => actions.reply(profileOf(ctx.from), 'terms'));
  // «Профиль» — B2 (§7.2, по умолчанию до скрина), «Тех поддержка» — контакт поддержки.
  direct.callbackQuery(BOT_CALLBACKS.profile, async (ctx) => {
    await ctx.answerCallbackQuery();
    await actions.reply(profileOf(ctx.from), 'b2');
  });
  direct.callbackQuery(BOT_CALLBACKS.support, async (ctx) => {
    await ctx.answerCallbackQuery();
    await actions.reply(profileOf(ctx.from), 'support');
  });
  // Оплата картой (§7.2, §8.3 п. 3–4): B5 пришлёт worker, B4a и B2 — outbox; ответ на кнопку —
  // после проверки, чтобы подсказать, если оплата выключена или ссылка уже готовится.
  direct.callbackQuery(BOT_CALLBACKS.payCard, async (ctx) => {
    const outcome = await actions.payCard(profileOf(ctx.from));
    await ctx.answerCallbackQuery(payAnswer(outcome));
  });
  direct.callbackQuery(new RegExp(`^${BOT_CALLBACKS.payRefresh}:`), async (ctx) => {
    const paymentId = parsePayRefresh(ctx.callbackQuery.data);
    if (paymentId === null) {
      await ctx.answerCallbackQuery();
      return;
    }
    // Сообщение с кнопкой — B5 со старой ссылкой: новая встанет в него (решение 30.09.2026).
    // У старого сообщения Telegram может не прислать текст, но id есть всегда.
    const messageId = ctx.callbackQuery.message?.message_id;
    const outcome = await actions.payRefresh(
      profileOf(ctx.from),
      paymentId,
      messageId === undefined ? undefined : String(messageId),
    );
    await ctx.answerCallbackQuery(payAnswer(outcome));
  });
  // На каждый callback — ответ (§7.2): незнакомая кнопка (старое сообщение) тоже не «висит».
  bot.on('callback_query', (ctx) => ctx.answerCallbackQuery());

  // Stars (§8.4): pre_checkout — ответ не позже 10 с, без очереди; оплата, возврат и состояние
  // подписки — в worker через webhook_events. Сбой проверки — отказ, а не молчание: без ответа
  // Telegram сам отменит оплату через 10 с.
  bot.on('pre_checkout_query', async (ctx) => {
    const query = ctx.preCheckoutQuery;
    let answer: PreCheckoutAnswer;
    try {
      answer = await actions.preCheckout({
        externalId: toExternalId(query.from.id),
        payload: query.invoice_payload,
        currency: query.currency,
        totalAmount: query.total_amount,
      });
    } catch (err) {
      options.logger.error({ err }, 'bot: pre_checkout не проверен — отказ');
      answer = { ok: false, error: PRE_CHECKOUT_ERRORS.failed };
    }
    await ctx.answerPreCheckoutQuery(
      answer.ok,
      answer.ok ? undefined : { error_message: answer.error },
    );
  });
  direct.on('message:successful_payment', async (ctx) => {
    const payment = ctx.message.successful_payment;
    if (payment.currency !== 'XTR') return;
    await actions.starsUpdate({
      event: 'successful_payment',
      externalId: toExternalId(ctx.from.id),
      objectId: payment.telegram_payment_charge_id,
      payload: { ...payment, date: ctx.message.date },
    });
  });
  direct.on('message:refunded_payment', async (ctx) => {
    const refund = ctx.message.refunded_payment;
    await actions.starsUpdate({
      event: 'refunded_payment',
      externalId: toExternalId(ctx.from.id),
      objectId: refund.telegram_payment_charge_id,
      payload: { ...refund, date: ctx.message.date },
    });
  });
  bot.on('subscription', async (ctx) => {
    const update = ctx.update.subscription;
    await actions.starsUpdate({
      event: `subscription.${update.state}`,
      externalId: toExternalId(update.user.id),
      objectId: update.invoice_payload,
      payload: { invoice_payload: update.invoice_payload, state: update.state },
    });
  });

  // Блокировка (§7.1): kicked → `bot_blocked_at`, member (снова запустил бота) → сброс.
  direct.on('my_chat_member', async (ctx) => {
    const status = ctx.myChatMember.new_chat_member.status;
    if (status === 'kicked' || status === 'member') {
      await actions.setBlocked(toExternalId(ctx.myChatMember.from.id), status === 'kicked');
    }
  });

  // Закрытый канал (§7.4). Остальные чаты, где бот администратор, не обрабатываем.
  const channel = bot.filter(
    (ctx) => options.channelId !== undefined && ctx.chat?.id === options.channelId,
  );
  // Вход по ссылке бота — отозвать её сразу: member_limit = 1 ограничивает только
  // одновременных участников. Ссылки владельца и других администраторов не трогаем.
  channel.on('chat_member', async (ctx) => {
    const { old_chat_member: before, new_chat_member: after, invite_link: link } = ctx.chatMember;
    const joined = !isMemberStatus(before) && isMemberStatus(after);
    if (!joined || link === undefined || link.creator.id !== ctx.me.id) return;
    await actions.channelJoined({
      chatId: toExternalId(ctx.chatMember.chat.id),
      inviteLink: link.invite_link,
      usedBy: toExternalId(after.user.id),
    });
  });
  // Права бота в канале сменились: без «Добавления участников» и «Блокировки» не выдать ссылку
  // и не удалить участника (при старте их проверяет worker).
  channel.on('my_chat_member', (ctx) => {
    const member = ctx.myChatMember.new_chat_member;
    const rights = channelRightsOf(member);
    const record = { status: member.status, ...rights };
    if (rights.canInviteUsers && rights.canRestrictMembers) {
      logger.info(record, 'bot: права бота в канале изменились — нужные права есть');
    } else {
      logger.error(record, 'bot: у бота в канале нет нужных прав — ссылки и удаление не работают');
    }
  });

  bot.catch(({ error, ctx }) => {
    // Логгер чистит токен из ошибки и не пишет payload запроса (§13.4).
    logger.error(
      { err: error, update_id: ctx.update.update_id },
      'bot: ошибка при обработке апдейта',
    );
  });

  return bot;
}
