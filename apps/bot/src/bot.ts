import { sequentialize } from '@grammyjs/runner';
import { type ApiClientOptions, Bot, type Context } from 'grammy';
import type { UserFromGetMe } from 'grammy/types';
import type { Logger } from './logger.ts';
import { createRetryTransformer } from './transformers.ts';

/**
 * Типы апдейтов, которые запрашивает бот (§7.1). Список передаётся в каждом `getUpdates`:
 * без него Telegram не присылает `chat_member`. Обработчики большинства типов появятся
 * на этапах 4 и 5 (канал — 4.5, `my_chat_member` — 4.4, Stars — 5.4).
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
 * Техническая заглушка этапа 0: показывает, что бот жив и ходит через ретранслятор.
 * TODO(этап 4.4, PLAN §7.2): заменить сценариями B1 (первый /start), B2 (есть доступ)
 * и B4 (нет доступа). Тексты, баннеры и кнопки — из `bot_texts` и `bot_assets` (этап 4.2).
 */
export const START_STUB_TEXT = 'Бот работает. Это техническая заглушка этапа 0.';

export interface CreateBotOptions {
  readonly token: string;
  readonly logger: Logger;
  /** Транспорт из `createBotApiTransport`: корень из пула и секрет ретранслятора. */
  readonly client?: ApiClientOptions;
  /** Готовый ответ getMe — только для тестов; в проде его запрашивает `bot.init()`. */
  readonly botInfo?: UserFromGetMe;
}

export function createBot(options: CreateBotOptions): Bot {
  const { logger } = options;
  const bot = new Bot(options.token, {
    ...(options.client === undefined ? {} : { client: options.client }),
    ...(options.botInfo === undefined ? {} : { botInfo: options.botInfo }),
  });
  bot.api.config.use(createRetryTransformer());

  bot.use(sequentialize(sequentializeKey));
  // TODO(этапы 4.3 и 4.6, PLAN §7.1): дедупликация по update_id в Valkey. Сейчас повтор
  // возможен после аварийного рестарта; при штатной остановке offset подтверждается (app.ts).

  // B1–B4 живут в личном чате (§7.2); /start в группах и каналах не обрабатываем.
  bot.chatType('private').command('start', async (ctx) => {
    await ctx.reply(START_STUB_TEXT);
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
