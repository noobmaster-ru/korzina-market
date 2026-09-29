import { sequentialize } from '@grammyjs/runner';
import { toExternalId } from '@tema/platform';
import { BOT_CALLBACKS } from '@tema/telegram';
import { type ApiClientOptions, Bot, type Context } from 'grammy';
import type { User, UserFromGetMe } from 'grammy/types';
import type { BotActions } from './actions.ts';
import type { Logger } from './logger.ts';
import { createRetryTransformer } from './transformers.ts';
import type { BotUserProfile } from './users.ts';

/**
 * Типы апдейтов, которые запрашивает бот (§7.1). Список передаётся в каждом `getUpdates`:
 * без него Telegram не присылает `chat_member`. Обработчики канала — этап 4.5, Stars — 5.4.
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

export interface CreateBotOptions {
  readonly token: string;
  readonly logger: Logger;
  /** Что бот делает по апдейтам: данные и задачи outbox (actions.ts). */
  readonly actions: BotActions;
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

/**
 * Сценарии бота (PLAN §7.1, §7.2; этап 4.4). Сообщения B1–B4 и ответы на кнопки и команды
 * отправляет worker (outbox, §7.3): обработчики только меняют данные и ставят задачу. Сам бот
 * отвечает Telegram лишь на callback — `answerCallbackQuery` снимает «часики» с кнопки сразу.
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
  // На каждый callback — ответ (§7.2): незнакомая кнопка (старое сообщение) тоже не «висит».
  bot.on('callback_query', (ctx) => ctx.answerCallbackQuery());

  // Блокировка (§7.1): kicked → `bot_blocked_at`, member (снова запустил бота) → сброс.
  direct.on('my_chat_member', async (ctx) => {
    const status = ctx.myChatMember.new_chat_member.status;
    if (status === 'kicked' || status === 'member') {
      await actions.setBlocked(toExternalId(ctx.myChatMember.from.id), status === 'kicked');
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
