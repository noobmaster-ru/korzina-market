import { type Bot, Context, HttpError } from 'grammy';
import type { Update } from 'grammy/types';
import { describe, expect, it } from 'vitest';
import { type BotActions, PRE_CHECKOUT_ERRORS } from '../src/actions.ts';
import { ALLOWED_UPDATES, createBot, sequentializeKey } from '../src/bot.ts';
import { createRetryTransformer } from '../src/transformers.ts';
import {
  BOT_INFO,
  BOT_TOKEN,
  CHANNEL_ID,
  callbackUpdate,
  channelRightsUpdate,
  chatMemberUpdate,
  memoryLogger,
  myChatMemberUpdate,
  recordingActions,
  textUpdate,
} from './helpers.ts';

interface Call {
  readonly method: string;
  readonly payload: Record<string, unknown>;
}

/** Бот без сети: вызовы Bot API перехватывает transformer, действия — записывают вызовы. */
function offlineBot(actions: BotActions = recordingActions(), channelId?: number) {
  const log = memoryLogger();
  const bot = createBot({
    token: BOT_TOKEN,
    logger: log.logger,
    actions,
    channelId,
    botInfo: BOT_INFO,
  });
  const calls: Call[] = [];
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    return { ok: true, result: true } as never;
  });
  return { bot, calls, log, actions };
}

function contextOf(bot: Bot, update: Update): Context {
  return new Context(update, bot.api, BOT_INFO);
}

const PROFILE_42 = {
  platform: 'telegram',
  externalId: 42,
  username: null,
  firstName: 'Тест',
  lastName: null,
  languageCode: null,
};

describe('сценарии (§7.2): бот меняет данные и ставит ответ в outbox, сам не пишет', () => {
  it('/start в личном чате — действие start с профилем; deep link — так же', async () => {
    const actions = recordingActions();
    const { bot, calls } = offlineBot(actions);
    await bot.handleUpdate(textUpdate('/start', 42));
    await bot.handleUpdate(textUpdate('/start ref_123', 42));
    expect(actions.starts).toEqual([PROFILE_42, PROFILE_42]);
    expect(calls).toEqual([]);
  });

  it('в группе и на прочие сообщения — ничего', async () => {
    const actions = recordingActions();
    const { bot, calls } = offlineBot(actions);
    await bot.handleUpdate(textUpdate('/start', -100_123));
    await bot.handleUpdate(textUpdate('привет', 42));
    expect(actions.starts).toEqual([]);
    expect(actions.replies).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('/paysupport и /terms — ответы через outbox', async () => {
    const actions = recordingActions();
    const { bot } = offlineBot(actions);
    await bot.handleUpdate(textUpdate('/paysupport', 42));
    await bot.handleUpdate(textUpdate('/terms', 42));
    expect(actions.replies.map((item) => item.reply)).toEqual(['paysupport', 'terms']);
  });

  it('кнопки: «часики» снимаются сразу; «Профиль» — B2, «Тех поддержка» — поддержка; незнакомая — только ответ', async () => {
    const actions = recordingActions();
    const { bot, calls } = offlineBot(actions);
    await bot.handleUpdate(callbackUpdate('profile'));
    await bot.handleUpdate(callbackUpdate('support'));
    await bot.handleUpdate(callbackUpdate('old-button'));
    expect(calls.map((call) => call.method)).toEqual([
      'answerCallbackQuery',
      'answerCallbackQuery',
      'answerCallbackQuery',
    ]);
    expect(actions.replies).toEqual([
      { profile: PROFILE_42, reply: 'b2' },
      { profile: PROFILE_42, reply: 'support' },
    ]);
  });

  it('кнопки оплаты (этап 5.2): карта и «Обновить ссылку» — действие, подсказка — если выключено или уже готовится', async () => {
    const actions = recordingActions();
    const { bot, calls } = offlineBot(actions);
    const paymentId = '0192f000-0000-7000-8000-00000000abcd';
    await bot.handleUpdate(callbackUpdate('pay_card'));
    const refresh = callbackUpdate(`pay_refresh:${paymentId}`);
    await bot.handleUpdate(refresh);
    await bot.handleUpdate(callbackUpdate('pay_refresh:не-id'));
    actions.payOutcome = 'disabled';
    await bot.handleUpdate(callbackUpdate('pay_card'));
    actions.payOutcome = 'busy';
    const busy = callbackUpdate(`pay_refresh:${paymentId}`);
    await bot.handleUpdate(busy);
    // «Обновить ссылку» передаёт само сообщение B5: новая ссылка встанет в него (этап 6).
    const messageIdOf = (update: typeof refresh) =>
      String(update.callback_query?.message?.message_id);
    expect(actions.payments).toEqual([
      { profile: PROFILE_42, refresh: null },
      { profile: PROFILE_42, refresh: paymentId, messageId: messageIdOf(refresh) },
      { profile: PROFILE_42, refresh: null },
      { profile: PROFILE_42, refresh: paymentId, messageId: messageIdOf(busy) },
    ]);
    expect(calls.map((call) => [call.method, call.payload.text ?? null])).toEqual([
      ['answerCallbackQuery', null],
      ['answerCallbackQuery', null],
      ['answerCallbackQuery', null],
      ['answerCallbackQuery', 'Оплата картой временно недоступна'],
      ['answerCallbackQuery', 'Ссылка уже готовится…'],
    ]);
  });

  it('my_chat_member в личном чате: kicked — блокировка, member — снята; канал — не про это', async () => {
    const actions = recordingActions();
    const { bot } = offlineBot(actions);
    await bot.handleUpdate(myChatMemberUpdate('kicked', 42));
    await bot.handleUpdate(myChatMemberUpdate('member', 42));
    await bot.handleUpdate(myChatMemberUpdate('kicked', -1_003_772_043_383));
    expect(actions.blocked).toEqual([
      { externalId: 42, blocked: true },
      { externalId: 42, blocked: false },
    ]);
  });

  it('повтор апдейта (тот же update_id) не обрабатывается второй раз (§7.1)', async () => {
    const actions = recordingActions();
    const { bot, log } = offlineBot(actions);
    const update = textUpdate('/start', 42);
    await bot.handleUpdate(update);
    await bot.handleUpdate(update);
    expect(actions.starts).toHaveLength(1);
    expect(log.records()).toContainEqual(
      expect.objectContaining({
        msg: 'bot: апдейт уже обработан — пропуск',
        update_id: update.update_id,
      }),
    );
  });

  it('ошибка действия уходит в bot.catch и логируется без токена', async () => {
    const actions = recordingActions();
    actions.failNextStart(
      new HttpError(
        "Network request for 'sendMessage' failed!",
        new Error(`connect ECONNRESET https://relay/bot${BOT_TOKEN}/sendMessage`),
      ),
    );
    const { bot, log } = offlineBot(actions);

    // handleUpdate бросает BotError, а в errorHandler его передаёт runner — повторяем это.
    await bot.handleUpdate(textUpdate('/start', 42)).catch((error) => bot.errorHandler(error));

    const [record] = log.records();
    expect(record).toMatchObject({ level: 50, msg: 'bot: ошибка при обработке апдейта' });
    expect(log.text()).toContain('ECONNRESET');
    expect(log.text()).not.toContain(BOT_TOKEN);
  });
});

describe('Stars (§8.4; этап 5.4)', () => {
  const payer = { id: 42, is_bot: false, first_name: 'Тест' };
  let nextId = 900_000;
  const preCheckoutUpdate = (payload: string, currency = 'XTR'): Update =>
    ({
      update_id: nextId++,
      pre_checkout_query: {
        id: `pcq-${nextId}`,
        from: payer,
        currency,
        total_amount: 299,
        invoice_payload: payload,
      },
    }) as Update;
  const serviceMessage = (fields: object): Update =>
    ({
      update_id: nextId++,
      message: {
        message_id: nextId,
        date: 1_790_000_000,
        chat: { id: 42, type: 'private', first_name: 'Тест' },
        from: payer,
        ...fields,
      },
    }) as Update;

  it('pre_checkout_query — ответ по проверке: да или отказ с текстом; сбой проверки — отказ, не молчание', async () => {
    const actions = recordingActions();
    const { bot, calls, log } = offlineBot(actions);
    await bot.handleUpdate(preCheckoutUpdate('sub:a'));
    expect(actions.preCheckouts).toEqual([
      { externalId: 42, payload: 'sub:a', currency: 'XTR', totalAmount: 299 },
    ]);
    expect(calls).toEqual([
      {
        method: 'answerPreCheckoutQuery',
        payload: { pre_checkout_query_id: `pcq-${nextId}`, ok: true },
      },
    ]);

    actions.preCheckoutAnswer = { ok: false, error: PRE_CHECKOUT_ERRORS.parallel };
    await bot.handleUpdate(preCheckoutUpdate('sub:b'));
    expect(calls.at(-1)?.payload).toMatchObject({
      ok: false,
      error_message: PRE_CHECKOUT_ERRORS.parallel,
    });

    // Без ответа Telegram сам отменит оплату через 10 с — отвечаем отказом сразу.
    actions.preCheckout = async () => {
      throw new Error('postgres недоступен');
    };
    await bot.handleUpdate(preCheckoutUpdate('sub:c'));
    expect(calls.at(-1)?.payload).toMatchObject({
      ok: false,
      error_message: PRE_CHECKOUT_ERRORS.failed,
    });
    expect(log.records().at(-1)).toMatchObject({ level: 50 });
  });

  it('successful_payment звёздами — в worker с датой сообщения; не XTR — пропуск; бот сам не пишет', async () => {
    const actions = recordingActions();
    const { bot, calls } = offlineBot(actions);
    const payment = {
      currency: 'XTR',
      total_amount: 299,
      invoice_payload: 'sub:a',
      telegram_payment_charge_id: 'stxCharge-1',
      provider_payment_charge_id: '',
      subscription_expiration_date: 1_792_592_000,
      is_recurring: true,
      is_first_recurring: true,
    };
    await bot.handleUpdate(serviceMessage({ successful_payment: payment }));
    await bot.handleUpdate(
      serviceMessage({ successful_payment: { ...payment, currency: 'RUB', total_amount: 49_900 } }),
    );
    expect(actions.starsUpdates).toEqual([
      {
        event: 'successful_payment',
        externalId: 42,
        objectId: 'stxCharge-1',
        payload: { ...payment, date: 1_790_000_000 },
      },
    ]);
    expect(calls).toEqual([]);
  });

  it('refunded_payment и апдейт subscription — в worker', async () => {
    const actions = recordingActions();
    const { bot, calls } = offlineBot(actions);
    await bot.handleUpdate(
      serviceMessage({
        refunded_payment: {
          currency: 'XTR',
          total_amount: 299,
          invoice_payload: 'sub:a',
          telegram_payment_charge_id: 'stxCharge-1',
        },
      }),
    );
    await bot.handleUpdate({
      update_id: nextId++,
      subscription: { user: payer, invoice_payload: 'sub:a', state: 'canceled' },
    } as Update);
    expect(actions.starsUpdates).toEqual([
      {
        event: 'refunded_payment',
        externalId: 42,
        objectId: 'stxCharge-1',
        payload: {
          currency: 'XTR',
          total_amount: 299,
          invoice_payload: 'sub:a',
          telegram_payment_charge_id: 'stxCharge-1',
          date: 1_790_000_000,
        },
      },
      {
        event: 'subscription.canceled',
        externalId: 42,
        objectId: 'sub:a',
        payload: { invoice_payload: 'sub:a', state: 'canceled' },
      },
    ]);
    expect(calls).toEqual([]);
  });
});

describe('закрытый канал (§7.4)', () => {
  const LINK = 'https://t.me/+AbCdEf0123456789';

  it('вход по ссылке бота — отзыв ссылки через worker; бот сам в Telegram не пишет', async () => {
    const actions = recordingActions();
    const { bot, calls } = offlineBot(actions, CHANNEL_ID);
    await bot.handleUpdate(
      chatMemberUpdate({ from: 'left', to: 'member', userId: 77, link: LINK }),
    );
    await bot.handleUpdate(
      chatMemberUpdate({ from: 'kicked', to: 'member', userId: 78, link: LINK }),
    );
    expect(actions.joins).toEqual([
      { chatId: CHANNEL_ID, inviteLink: LINK, usedBy: 77 },
      { chatId: CHANNEL_ID, inviteLink: LINK, usedBy: 78 },
    ]);
    expect(calls).toEqual([]);
  });

  it('не трогаем: ссылки других администраторов, вход без ссылки, выход, чужой чат, канал не задан', async () => {
    const actions = recordingActions();
    const { bot } = offlineBot(actions, CHANNEL_ID);
    await bot.handleUpdate(
      chatMemberUpdate({ from: 'left', to: 'member', link: LINK, creatorId: 1 }),
    );
    await bot.handleUpdate(chatMemberUpdate({ from: 'left', to: 'member' }));
    await bot.handleUpdate(chatMemberUpdate({ from: 'member', to: 'left', link: LINK }));
    await bot.handleUpdate(chatMemberUpdate({ from: 'member', to: 'administrator', link: LINK }));
    await bot.handleUpdate(
      chatMemberUpdate({ from: 'left', to: 'member', link: LINK, chatId: -100_111 }),
    );
    expect(actions.joins).toEqual([]);

    const disabled = recordingActions();
    const { bot: noChannel } = offlineBot(disabled);
    await noChannel.handleUpdate(chatMemberUpdate({ from: 'left', to: 'member', link: LINK }));
    expect(disabled.joins).toEqual([]);
  });

  it('права бота в канале: нужные есть — info, отняли или удалили бота — error', async () => {
    const actions = recordingActions();
    const { bot, log } = offlineBot(actions, CHANNEL_ID);
    await bot.handleUpdate(channelRightsUpdate({ canInviteUsers: true, canRestrictMembers: true }));
    await bot.handleUpdate(
      channelRightsUpdate({ canInviteUsers: true, canRestrictMembers: false }),
    );
    await bot.handleUpdate(channelRightsUpdate('left'));
    await bot.handleUpdate(channelRightsUpdate('left', -100_111));
    expect(
      log.records().map(({ level, msg, status, canRestrictMembers }) => ({
        level,
        msg,
        status,
        canRestrictMembers,
      })),
    ).toEqual([
      {
        level: 30,
        msg: 'bot: права бота в канале изменились — нужные права есть',
        status: 'administrator',
        canRestrictMembers: true,
      },
      {
        level: 50,
        msg: 'bot: у бота в канале нет нужных прав — ссылки и удаление не работают',
        status: 'administrator',
        canRestrictMembers: false,
      },
      {
        level: 50,
        msg: 'bot: у бота в канале нет нужных прав — ссылки и удаление не работают',
        status: 'left',
        canRestrictMembers: false,
      },
    ]);
    // Блокировку в личке это не задевает.
    expect(actions.blocked).toEqual([]);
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
    const slow = recordingActions();
    const { bot } = offlineBot({
      ...slow,
      async start(profile) {
        events.push(`begin:${profile.externalId}`);
        await new Promise((resolve) => setTimeout(resolve, 30));
        events.push(`end:${profile.externalId}`);
      },
      // Каждый апдейт — новый: повторы здесь не проверяем.
      seen: async () => false,
    });

    await Promise.all([
      bot.handleUpdate(textUpdate('/start', 42)),
      bot.handleUpdate(textUpdate('/start', 42)),
    ]);
    expect(events).toEqual(['begin:42', 'end:42', 'begin:42', 'end:42']);

    events.length = 0;
    await Promise.all([
      bot.handleUpdate(textUpdate('/start', 42)),
      bot.handleUpdate(textUpdate('/start', 43, 43)),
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
