import { type Bot, Context, HttpError } from 'grammy';
import type { Update } from 'grammy/types';
import { describe, expect, it } from 'vitest';
import { ALLOWED_UPDATES, createBot, START_STUB_TEXT, sequentializeKey } from '../src/bot.ts';
import { createRetryTransformer } from '../src/transformers.ts';
import { BOT_INFO, BOT_TOKEN, memoryLogger, textUpdate } from './helpers.ts';

interface Call {
  readonly method: string;
  readonly payload: Record<string, unknown>;
}

/** Бот без сети: все вызовы Bot API перехватывает transformer. */
function offlineBot(respond?: (call: Call) => Promise<unknown> | unknown) {
  const log = memoryLogger();
  const bot = createBot({ token: BOT_TOKEN, logger: log.logger, botInfo: BOT_INFO });
  const calls: Call[] = [];
  bot.api.config.use(async (_prev, method, payload) => {
    const call = { method, payload: payload as Record<string, unknown> };
    calls.push(call);
    const result = respond === undefined ? true : await respond(call);
    return { ok: true, result } as never;
  });
  return { bot, calls, log };
}

function contextOf(bot: Bot, update: Update): Context {
  return new Context(update, bot.api, BOT_INFO);
}

describe('/start (заглушка этапа 0)', () => {
  it('в личном чате отвечает технической заглушкой без кнопок', async () => {
    const { bot, calls } = offlineBot();

    await bot.handleUpdate(textUpdate('/start', 42));

    expect(calls).toEqual([
      { method: 'sendMessage', payload: { chat_id: 42, text: START_STUB_TEXT } },
    ]);
  });

  it('deep link /start <payload> обрабатывается так же', async () => {
    const { bot, calls } = offlineBot();
    await bot.handleUpdate(textUpdate('/start ref_123', 42));
    expect(calls.map((call) => call.payload.text)).toEqual([START_STUB_TEXT]);
  });

  it('в группе и на прочие сообщения не отвечает', async () => {
    const { bot, calls } = offlineBot();
    await bot.handleUpdate(textUpdate('/start', -100_123));
    await bot.handleUpdate(textUpdate('привет', 42));
    expect(calls).toEqual([]);
  });

  it('ошибка Bot API уходит в bot.catch и логируется без токена', async () => {
    const { bot, log } = offlineBot(() => {
      throw new HttpError(
        "Network request for 'sendMessage' failed!",
        new Error(`connect ECONNRESET https://relay/bot${BOT_TOKEN}/sendMessage`),
      );
    });

    // handleUpdate бросает BotError, а в errorHandler его передаёт runner — повторяем это.
    await bot.handleUpdate(textUpdate('/start', 42)).catch((error) => bot.errorHandler(error));

    const [record] = log.records();
    expect(record).toMatchObject({ level: 50, msg: 'bot: ошибка при обработке апдейта' });
    expect(log.text()).toContain('ECONNRESET');
    expect(log.text()).not.toContain(BOT_TOKEN);
  });
});

describe('sequentialize (§7.1)', () => {
  it('ключ — chat.id; апдейты без чата не упорядочиваются', () => {
    const { bot } = offlineBot();
    expect(sequentializeKey(contextOf(bot, textUpdate('/start', 42)))).toBe('42');
    expect(sequentializeKey(contextOf(bot, textUpdate('/start', -100_5)))).toBe('-1005');

    const callback = {
      update_id: 1,
      callback_query: {
        id: 'cb',
        from: { id: 42, is_bot: false, first_name: 'Тест' },
        chat_instance: 'x',
        data: 'profile',
        message: { message_id: 1, date: 0, chat: { id: 42, type: 'private', first_name: 'Т' } },
      },
    } as Update;
    expect(sequentializeKey(contextOf(bot, callback))).toBe('42');

    const preCheckout = {
      update_id: 2,
      pre_checkout_query: {
        id: 'pcq',
        from: { id: 42, is_bot: false, first_name: 'Тест' },
        currency: 'XTR',
        total_amount: 299,
        invoice_payload: 'p',
      },
    } as Update;
    expect(sequentializeKey(contextOf(bot, preCheckout))).toBeUndefined();
  });

  it('двойной /start в одном чате обрабатывается строго по очереди, разные чаты — параллельно', async () => {
    const events: string[] = [];
    const { bot } = offlineBot(async (call) => {
      const chat = String(call.payload.chat_id);
      events.push(`begin:${chat}`);
      await new Promise((resolve) => setTimeout(resolve, 30));
      events.push(`end:${chat}`);
      return { message_id: 1, date: 0, chat: { id: call.payload.chat_id, type: 'private' } };
    });

    await Promise.all([
      bot.handleUpdate(textUpdate('/start', 42)),
      bot.handleUpdate(textUpdate('/start', 42)),
    ]);
    expect(events).toEqual(['begin:42', 'end:42', 'begin:42', 'end:42']);

    events.length = 0;
    await Promise.all([
      bot.handleUpdate(textUpdate('/start', 42)),
      bot.handleUpdate(textUpdate('/start', 43)),
    ]);
    expect(events.slice(0, 2).sort()).toEqual(['begin:42', 'begin:43']);
  });
});

describe('allowed_updates', () => {
  it('ровно список из §7.1', () => {
    expect([...ALLOWED_UPDATES]).toEqual([
      'message',
      'callback_query',
      'chat_member',
      'my_chat_member',
      'chat_join_request',
      'pre_checkout_query',
      'subscription',
    ]);
  });
});

describe('createRetryTransformer', () => {
  const tooMany = {
    ok: false,
    error_code: 429,
    description: 'Too Many Requests',
    parameters: { retry_after: 0 },
  };

  function counting(responses: Array<() => unknown>) {
    let calls = 0;
    const prev = (async () => {
      const next = responses[Math.min(calls, responses.length - 1)] as () => unknown;
      calls += 1;
      return next();
    }) as never;
    return { prev, count: () => calls };
  }

  it('429 с retry_after повторяет', async () => {
    const retry = createRetryTransformer();
    const { prev, count } = counting([() => tooMany, () => ({ ok: true, result: true })]);
    const result = await retry(prev, 'sendMessage', { chat_id: 1, text: 'x' });
    expect(result).toEqual({ ok: true, result: true });
    expect(count()).toBe(2);
  });

  it('getUpdates не трогает: повторы делает runner', async () => {
    const retry = createRetryTransformer();
    const { prev, count } = counting([() => tooMany]);
    const result = await retry(prev, 'getUpdates', { offset: 0 });
    expect(result).toEqual(tooMany);
    expect(count()).toBe(1);
  });

  it('сетевую ошибку не повторяет — иначе возможен дубль сообщения', async () => {
    const retry = createRetryTransformer();
    const { prev, count } = counting([
      () => {
        throw new HttpError("Network request for 'sendMessage' failed!", new Error('timeout'));
      },
    ]);
    await expect(retry(prev, 'sendMessage', { chat_id: 1, text: 'x' })).rejects.toBeInstanceOf(
      HttpError,
    );
    expect(count()).toBe(1);
  });
});
