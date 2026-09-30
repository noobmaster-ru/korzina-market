import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { createS3Client } from '@tema/storage/s3';
import { createFakeS3, type FakeS3 } from '@tema/storage/testing';
import { BOT_TEXTS, type SendLimiter, type SendPriority } from '@tema/telegram';
import { parseStarsPayload, STARS_SUBSCRIPTION_PERIOD_S } from '@tema/telegram/bot-api';
import { InputFile } from 'grammy';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type OutboxContext,
  RateLimitedError,
  runOutboxDispatch,
  SendLimitBusyError,
} from '../src/bot/outbox.ts';
import {
  createTestUser,
  defaultResult,
  type FakeBotApi,
  fakeBotApi,
  silentLogger,
  type TestUser,
} from './bot-helpers.ts';

// outbox.dispatch (PLAN §7.2, §7.3; этап 4.6) на настоящем PostgreSQL: тексты бота с правками,
// плейсхолдеры из БД, клавиатуры, баннер из fake-S3 и кэш file_id, учёт notifications_sent,
// исходы Bot API. Bot API и лимитер — в памяти.

const NOW = new Date('2026-09-29T10:00:00Z');
const MINIAPP = 'https://app.staging.example.ru/?v=build-7';
const first = { lastAttempt: false } as const;

let testDb: TestDatabase;
let fake: FakeS3;
let bot: FakeBotApi;
let acquired: SendPriority[];
let limiterAllows = true;

const limiter: SendLimiter = {
  async acquire(_chatId, priority) {
    acquired.push(priority);
    return limiterAllows;
  },
};

function ctx(): OutboxContext {
  return {
    db: testDb.db,
    logger: silentLogger,
    api: bot.api,
    limiter,
    s3: createS3Client(fake.config()),
    miniAppUrl: MINIAPP,
    appDomain: 'tema.example.ru',
    now: () => NOW,
  };
}

type Kind = 'b1' | 'b3' | 'b4' | 'b6' | 'invite';

/** Строка уведомления, как её ставит `enqueueOutbox`. */
async function queueNotification(user: TestUser, kind: Kind, ref: string) {
  await testDb.db
    .insertInto('notifications_sent')
    .values({ user_id: user.userId, kind, ref })
    .execute();
}

async function notification(user: TestUser, kind: Kind, ref: string) {
  return testDb.db
    .selectFrom('notifications_sent')
    .select(['sent_at', 'failure'])
    .where('user_id', '=', user.userId)
    .where('kind', '=', kind)
    .where('ref', '=', ref)
    .executeTakeFirstOrThrow();
}

/** Платёж для B5: сумма в копейках идёт в текст («… в размере 499 руб.»). */
async function b5Payment(user: TestUser, amount: number): Promise<string> {
  const row = await testDb.db
    .insertInto('payments')
    .values({
      user_id: user.userId,
      provider: 'yookassa',
      kind: 'initial',
      amount,
      currency: 'RUB',
      status: 'pending',
      idempotence_key: `bot-${user.userId}-${amount}`,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

const MAIN_KEYBOARD = {
  inline_keyboard: [
    [{ text: '📲 Открыть приложение', web_app: { url: MINIAPP } }],
    [
      { text: '👤 Профиль', callback_data: 'profile' },
      { text: '🆘 Тех поддержка', callback_data: 'support' },
    ],
  ],
};

beforeAll(async () => {
  [testDb, fake] = await Promise.all([createTestDatabase(), createFakeS3()]);
}, 30_000);

afterAll(async () => {
  await Promise.all([testDb?.destroy(), fake?.close()]);
});

beforeEach(async () => {
  bot = fakeBotApi();
  acquired = [];
  limiterAllows = true;
  await testDb.db.deleteFrom('bot_texts').execute();
  await testDb.db
    .updateTable('bot_assets')
    .set({
      s3_key: null,
      width: null,
      height: null,
      telegram_file_id: null,
      telegram_file_key: null,
    })
    .execute();
  await testDb.db
    .updateTable('app_settings')
    .set({
      support_username: 'noobmaster_rus',
      yookassa_enabled_in_bot: false,
      stars_enabled: false,
    })
    .execute();
});

describe('виды сообщений', () => {
  it('B1: конец триала, поддержка, ссылки на документы, клавиатура 1+2; учёт и повтор', async () => {
    const user = await createTestUser(testDb.db, { trialEndsAt: new Date('2026-10-29T09:30:00Z') });
    await queueNotification(user, 'b1', 'trial');
    const job = {
      user_id: user.userId,
      kind: 'b1',
      priority: 'reply',
      notification: { kind: 'b1', ref: 'trial' },
    };
    expect(await runOutboxDispatch(ctx(), job, first)).toMatchObject({ status: 'sent' });
    expect(acquired).toEqual(['reply']);
    const [call] = bot.calls;
    expect(call?.method).toBe('sendMessage');
    expect(call?.payload).toMatchObject({
      chat_id: user.chatId,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: MAIN_KEYBOARD,
    });
    const text = String(call?.payload.text);
    expect(text).toContain('открыт до <b>29.10</b>');
    expect(text).toContain('Поддержка — @noobmaster_rus');
    expect(text).toContain('<a href="https://tema.example.ru/offer">оферте</a>');
    expect(text).toContain('<a href="https://tema.example.ru/privacy">');
    expect((await notification(user, 'b1', 'trial')).sent_at).toEqual(NOW);

    // Повтор той же задачи — уведомление уже отправлено, второго сообщения нет.
    expect(await runOutboxDispatch(ctx(), job, first)).toEqual({
      status: 'skipped',
      reason: 'already_handled',
    });
    expect(bot.calls).toHaveLength(1);
  });

  it('B2: статус в бесплатный месяц — дни и дата в UTC; без доступа — свой текст', async () => {
    const trial = await createTestUser(testDb.db, {
      trialEndsAt: new Date('2026-10-26T05:29:00Z'),
    });
    await runOutboxDispatch(ctx(), { user_id: trial.userId, kind: 'b2', priority: 'reply' }, first);
    const text = String(bot.calls[0]?.payload.text);
    expect(text).toContain('Дней до окончания подписки: <b>26</b>');
    expect(text).toContain('Доступ открыт до: <b>26.10.2026 05:29</b> UTC');

    const expired = await createTestUser(testDb.db, {
      trialEndsAt: new Date('2026-09-01T00:00:00Z'),
    });
    await runOutboxDispatch(
      ctx(),
      { user_id: expired.userId, kind: 'b2', priority: 'reply' },
      first,
    );
    expect(bot.calls[1]?.payload.text).toBe(BOT_TEXTS['b2.inactive'].default);
    expect(bot.calls[1]?.payload.reply_markup).toEqual(MAIN_KEYBOARD);
  });

  it('B2 подписки: автопродление — дата списания [9291]; выключено — конец доступа; past_due — следующая попытка', async () => {
    const plan = await testDb.db
      .selectFrom('plans')
      .select('id')
      .where('is_active', '=', true)
      .executeTakeFirstOrThrow();
    const subscribe = async (values: Record<string, unknown>) => {
      const user = await createTestUser(testDb.db);
      const method = await testDb.db
        .insertInto('payment_methods')
        .values({ user_id: user.userId, provider_pm_id: `pm-${user.userId}`, type: 'bank_card' })
        .returning('id')
        .executeTakeFirstOrThrow();
      await testDb.db
        .insertInto('subscriptions')
        .values({
          user_id: user.userId,
          plan_id: plan.id,
          provider: 'yookassa',
          auto_renew: true,
          current_period_start: new Date('2026-09-26T05:29:00Z'),
          current_period_end: new Date('2026-10-26T05:29:00Z'),
          next_charge_at: new Date('2026-10-26T05:29:00Z'),
          payment_method_id: method.id,
          price_amount: 49900,
          price_currency: 'RUB',
          period_days: 30,
          ...values,
        })
        .execute();
      await runOutboxDispatch(
        ctx(),
        { user_id: user.userId, kind: 'b2', priority: 'reply' },
        first,
      );
      return String(bot.calls.at(-1)?.payload.text);
    };

    expect(await subscribe({})).toBe(
      [
        'Информация: Статус подписки: ✅ <b>Подписка активна</b>',
        'Дней до окончания подписки: <b>26</b>',
        'Дата следующего списания: <b>26.10.2026 05:29</b> UTC',
        'Автопродление подписки: ✅ <b>Включено</b>',
      ].join('\n'),
    );
    // Автопродление отключено — 9465 1 в 1: даты списания нет («---»).
    const canceled = await subscribe({ auto_renew: false, next_charge_at: null });
    expect(canceled).toBe(
      [
        'Информация: Статус подписки: ✅ <b>Подписка активна</b>',
        'Дней до окончания подписки: <b>26</b>',
        'Дата следующего списания: <b>---</b> UTC',
        'Автопродление подписки: ❌ <b>Выключено</b>',
      ].join('\n'),
    );
    const pastDue = await subscribe({
      status: 'past_due',
      current_period_end: new Date('2026-09-28T05:29:00Z'),
      grace_until: new Date('2026-10-03T05:29:00Z'),
      next_charge_at: new Date('2026-09-30T05:29:00Z'),
    });
    expect(pastDue).toContain('⚠️ <b>Не удалось продлить подписку</b>');
    expect(pastDue).toContain('Дней до окончания подписки: <b>3</b>');
    expect(pastDue).toContain('Следующая попытка списания: <b>30.09.2026 05:29</b> UTC');
    expect(bot.calls.at(-1)?.payload.reply_markup).toEqual(MAIN_KEYBOARD);
  });

  it('B6: ссылка внутри [9290] и отметка ссылки вместе с B6; без ссылки — свой текст', async () => {
    const user = await createTestUser(testDb.db, { trialEndsAt: new Date('2026-10-29T00:00:00Z') });
    const link = 'https://t.me/+PaidLink1';
    await queueNotification(user, 'b6', 'payment-1');
    await queueNotification(user, 'invite', link);
    await runOutboxDispatch(
      ctx(),
      {
        user_id: user.userId,
        kind: 'b6',
        priority: 'transactional',
        notification: { kind: 'b6', ref: 'payment-1' },
        covers: [{ kind: 'invite', ref: link }],
        invite_link: link,
      },
      first,
    );
    const text = String(bot.calls[0]?.payload.text);
    expect(text.startsWith('✅ <b>ОПЛАТА ПРОИЗВЕДЕНА УСПЕШНО</b>')).toBe(true);
    expect(text).toContain(`<b>${link}</b>`);
    expect(text).toContain('Поддержка — @noobmaster_rus');
    expect(bot.calls[0]?.payload.reply_markup).toEqual(MAIN_KEYBOARD);
    expect((await notification(user, 'b6', 'payment-1')).sent_at).toEqual(NOW);
    expect((await notification(user, 'invite', link)).sent_at).toEqual(NOW);

    await runOutboxDispatch(
      ctx(),
      { user_id: user.userId, kind: 'b6', priority: 'transactional' },
      first,
    );
    expect(bot.calls[1]?.payload.text).toBe(
      BOT_TEXTS['b6.no_link'].default.replace('{SUPPORT}', '@noobmaster_rus'),
    );
  });

  it('B4: цена тарифа, числа каталога, кнопки оплаты — по флагам; звёзды — счёт, без него — шторка', async () => {
    const user = await createTestUser(testDb.db, { trialEndsAt: new Date('2026-09-01T00:00:00Z') });
    await runOutboxDispatch(ctx(), { user_id: user.userId, kind: 'b4', priority: 'reply' }, first);
    const noButtons = bot.calls[0]?.payload;
    expect(String(noButtons?.text)).toContain('<b>Подписка — 499 ₽/мес</b>');
    expect(String(noButtons?.text)).toContain('✔️ 0 проверенных поставщиков');
    expect(noButtons?.reply_markup).toBeUndefined();

    await testDb.db
      .updateTable('app_settings')
      .set({ yookassa_enabled_in_bot: true, stars_enabled: true })
      .execute();
    const invoiceUrl = 'https://t.me/$StarsInvoiceB4';
    bot.respond((call) => (call.method === 'createInvoiceLink' ? invoiceUrl : defaultResult(call)));
    await runOutboxDispatch(ctx(), { user_id: user.userId, kind: 'b4', priority: 'reply' }, first);
    // Звёзды — счёт-подписка на этого пользователя url-кнопкой (§8.4 п. 1, этап 5.4).
    const invoice = bot.calls[1];
    expect(invoice?.method).toBe('createInvoiceLink');
    expect(invoice?.payload).toMatchObject({
      title: 'Подписка ТЕМА',
      currency: 'XTR',
      prices: [{ label: 'Подписка ТЕМА', amount: 299 }],
      subscription_period: STARS_SUBSCRIPTION_PERIOD_S,
    });
    expect(parseStarsPayload(String(invoice?.payload.payload))).toEqual({ userId: user.userId });
    // Карта — в чат: B5 или B4a (этап 5.2).
    expect(bot.calls[2]?.payload.reply_markup).toEqual({
      inline_keyboard: [
        [{ text: 'Оплата РФ картой 🇷🇺', callback_data: 'pay_card' }],
        [{ text: 'Оплата звёздами ⭐', url: invoiceUrl }],
      ],
    });

    // Счёт не создался — звёзды открывают шторку оплаты в Mini App, сообщение уходит.
    bot.respond((call) =>
      call.method === 'createInvoiceLink'
        ? { error: { error_code: 502, description: 'Bad Gateway' } }
        : defaultResult(call),
    );
    await runOutboxDispatch(ctx(), { user_id: user.userId, kind: 'b4', priority: 'reply' }, first);
    const sheet = 'https://app.staging.example.ru/home?v=build-7&sheet=payment';
    expect(bot.calls.at(-1)?.payload.reply_markup).toEqual({
      inline_keyboard: [
        [{ text: 'Оплата РФ картой 🇷🇺', callback_data: 'pay_card' }],
        [{ text: 'Оплата звёздами ⭐', web_app: { url: sheet } }],
      ],
    });
  });

  it('B8 «автопродление отключено» — кнопки оплаты как у B4, звёзды — счёт; конфликт Stars — текст и меню', async () => {
    const user = await createTestUser(testDb.db);
    await testDb.db.updateTable('app_settings').set({ stars_enabled: true }).execute();
    const invoiceUrl = 'https://t.me/$StarsInvoiceB8';
    bot.respond((call) => (call.method === 'createInvoiceLink' ? invoiceUrl : defaultResult(call)));
    await runOutboxDispatch(
      ctx(),
      { user_id: user.userId, kind: 'b8', priority: 'transactional', b8: { outcome: 'stopped' } },
      first,
    );
    expect(String(bot.calls.at(-1)?.payload.text)).toContain('Не удалось продлить подписку');
    expect(bot.calls.at(-1)?.payload.reply_markup).toEqual({
      inline_keyboard: [[{ text: 'Оплата звёздами ⭐', url: invoiceUrl }]],
    });

    // Продление звёздами снова отключено: автопродление уже у другой подписки (§8.1).
    await runOutboxDispatch(
      ctx(),
      { user_id: user.userId, kind: 'stars_conflict', priority: 'transactional' },
      first,
    );
    expect(String(bot.calls.at(-1)?.payload.text)).toContain('<b>Продление звёздами отключено</b>');
    expect(bot.calls.at(-1)?.payload.reply_markup).toEqual(MAIN_KEYBOARD);
  });

  it('B4a — форма в шторке оплаты; B5 — ссылка текстом [9467] и «Обновить ссылку» с платежом', async () => {
    const user = await createTestUser(testDb.db);
    await runOutboxDispatch(ctx(), { user_id: user.userId, kind: 'b4a', priority: 'reply' }, first);
    expect(String(bot.calls[0]?.payload.text)).toContain('<b>Заполните данные для чека</b>');
    expect(bot.calls[0]?.payload.reply_markup).toEqual({
      inline_keyboard: [
        [
          {
            text: 'Заполнить данные 🧾',
            web_app: { url: 'https://app.staging.example.ru/home?v=build-7&sheet=payment' },
          },
        ],
      ],
    });

    const payUrl = 'https://yoomoney.ru/checkout/payments/v2/contract?orderId=2e5f-abc';
    const paymentId = await b5Payment(user, 149_050);
    await runOutboxDispatch(
      ctx(),
      {
        user_id: user.userId,
        kind: 'b5',
        priority: 'reply',
        pay_url: payUrl,
        payment_id: paymentId,
      },
      first,
    );
    expect(bot.calls[1]?.method).toBe('sendMessage');
    expect(bot.calls[1]?.payload.text).toBe(
      [
        '🔗 Ссылка для оплаты доступна ниже 🇷🇺 👇',
        payUrl,
        '',
        '<blockquote expandable>Данная ссылка действительна в течение часа. Ваш доступ к базе придет в бот после оплаты. Доступ приходит сразу, в случаях большой нагрузки в течение суток. Переходя по ссылке, ты соглашаешься с условиями договора <a href="https://tema.example.ru/offer">оферты</a> и <a href="https://tema.example.ru/privacy">политикой ОПД.</a> После оплаты я пришлю тебе персональное приглашение в закрытый чат. Оплачивая вы соглашаетесь на ежемесячную подписку. Через 30 дней с вашего счета будет списана сумма в размере 1\u00a0490,50 руб. для продления доступа к базе на следующий месяц. Подписку можно отменить в любой момент.</blockquote>',
      ].join('\n'),
    );
    expect(bot.calls[1]?.payload.reply_markup).toEqual({
      inline_keyboard: [
        [{ text: '🔁 Обновить ссылку', callback_data: `pay_refresh:${paymentId}` }],
      ],
    });
  });

  it('«Обновить ссылку» (этап 6): новая ссылка — правкой того же сообщения; сообщения нет — новым', async () => {
    const user = await createTestUser(testDb.db);
    const paymentId = await b5Payment(user, 49_900);
    const job = {
      user_id: user.userId,
      kind: 'b5',
      priority: 'reply',
      pay_url: 'https://yoomoney.ru/checkout/payments/v2/contract?orderId=new',
      payment_id: paymentId,
      edit_message_id: '731',
    };
    expect(await runOutboxDispatch(ctx(), job, first)).toEqual({
      status: 'sent',
      messageId: '731',
    });
    expect(bot.calls).toHaveLength(1);
    expect(bot.calls[0]).toMatchObject({
      method: 'editMessageText',
      payload: {
        chat_id: user.chatId,
        message_id: 731,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        reply_markup: {
          inline_keyboard: [
            [{ text: '🔁 Обновить ссылку', callback_data: `pay_refresh:${paymentId}` }],
          ],
        },
      },
    });
    expect(String(bot.calls[0]?.payload.text)).toContain('orderId=new');
    expect(String(bot.calls[0]?.payload.text)).toContain('в размере 499 руб. для продления');

    // Тот же текст (повтор задачи после правки) — «not modified»: успех, нового сообщения нет.
    bot.respond(() => ({
      error: {
        error_code: 400,
        description:
          'Bad Request: message is not modified: specified new message content and reply markup are exactly the same',
      },
    }));
    expect(await runOutboxDispatch(ctx(), job, first)).toMatchObject({ status: 'sent' });
    expect(bot.calls.map((call) => call.method)).toEqual(['editMessageText', 'editMessageText']);

    // Сообщение удалено — правка невозможна, ссылка приходит новым сообщением.
    bot.respond((call) =>
      call.method === 'editMessageText'
        ? { error: { error_code: 400, description: 'Bad Request: message to edit not found' } }
        : defaultResult(call),
    );
    const resent = await runOutboxDispatch(ctx(), job, first);
    expect(resent).toMatchObject({ status: 'sent' });
    expect(resent).not.toEqual({ status: 'sent', messageId: '731' });
    expect(bot.calls.slice(2).map((call) => call.method)).toEqual([
      'editMessageText',
      'sendMessage',
    ]);
    expect(String(bot.calls.at(-1)?.payload.text)).toContain('orderId=new');

    // Бот заблокирован — как у отправки: отметка, без нового сообщения.
    bot.respond(() => ({
      error: { error_code: 403, description: 'Forbidden: bot was blocked by the user' },
    }));
    expect(await runOutboxDispatch(ctx(), job, first)).toEqual({
      status: 'skipped',
      reason: 'blocked',
    });
    expect(bot.calls.at(-1)?.method).toBe('editMessageText');
  });

  it('«Тех поддержка» — ответ 9466 с клавиатурой 1+2', async () => {
    const user = await createTestUser(testDb.db);
    await runOutboxDispatch(
      ctx(),
      { user_id: user.userId, kind: 'support', priority: 'reply' },
      first,
    );
    expect(bot.calls[0]?.payload.text).toBe(
      'Если у тебя возникли сложности или вопросы, свяжись с нами: @noobmaster_rus',
    );
    expect(bot.calls[0]?.payload.reply_markup).toEqual(MAIN_KEYBOARD);
  });

  it('правка текста в админке действует с ближайшего сообщения; пустая поддержка — заглушка', async () => {
    const user = await createTestUser(testDb.db);
    await testDb.db
      .insertInto('bot_texts')
      .values({ key: 'support', body: 'Пишите: {SUPPORT}' })
      .execute();
    await testDb.db.updateTable('app_settings').set({ support_username: null }).execute();
    await runOutboxDispatch(
      ctx(),
      { user_id: user.userId, kind: 'support', priority: 'reply' },
      first,
    );
    expect(bot.calls[0]?.payload.text).toBe('Пишите: скоро появится');
    expect(bot.calls[0]?.payload.reply_markup).toEqual(MAIN_KEYBOARD);
  });

  it('ссылка в канал и /terms', async () => {
    const user = await createTestUser(testDb.db);
    await runOutboxDispatch(
      ctx(),
      {
        user_id: user.userId,
        kind: 'invite',
        priority: 'transactional',
        invite_link: 'https://t.me/+AbCdEf123',
      },
      first,
    );
    expect(String(bot.calls[0]?.payload.text)).toContain('<b>https://t.me/+AbCdEf123</b>');
    await runOutboxDispatch(
      ctx(),
      { user_id: user.userId, kind: 'terms', priority: 'reply' },
      first,
    );
    expect(String(bot.calls[1]?.payload.text)).toContain(
      '<a href="https://tema.example.ru/offer">Публичная оферта</a>',
    );
  });
});

describe('баннер', () => {
  it('первая отправка грузит картинку из S3 и запоминает file_id; дальше — по file_id', async () => {
    fake.put('images/banner-b3.jpg', Buffer.from('jpeg-bytes'), 'image/jpeg');
    await testDb.db
      .updateTable('bot_assets')
      .set({ s3_key: 'images/banner-b3.jpg', width: 1280, height: 720 })
      .where('key', '=', 'b3')
      .execute();
    const a = await createTestUser(testDb.db);
    await runOutboxDispatch(
      ctx(),
      { user_id: a.userId, kind: 'b3', priority: 'background' },
      first,
    );
    const [upload] = bot.calls;
    expect(upload?.method).toBe('sendPhoto');
    expect(upload?.payload.photo).toBeInstanceOf(InputFile);
    expect(upload?.payload).toMatchObject({ parse_mode: 'HTML', reply_markup: MAIN_KEYBOARD });
    expect(String(upload?.payload.caption)).toContain('<b>Ответы на частые вопросы</b>');
    expect(
      await testDb.db
        .selectFrom('bot_assets')
        .select(['telegram_file_id', 'telegram_file_key'])
        .where('key', '=', 'b3')
        .executeTakeFirstOrThrow(),
    ).toEqual({ telegram_file_id: 'photo-big', telegram_file_key: 'images/banner-b3.jpg' });

    const b = await createTestUser(testDb.db);
    await runOutboxDispatch(
      ctx(),
      { user_id: b.userId, kind: 'b3', priority: 'background' },
      first,
    );
    expect(bot.calls[1]?.payload.photo).toBe('photo-big');
  });

  it('file_id от прежней картинки не используется; без S3 — сообщение текстом', async () => {
    fake.put('images/banner-b1-new.jpg', Buffer.from('new'), 'image/jpeg');
    await testDb.db
      .updateTable('bot_assets')
      .set({
        s3_key: 'images/banner-b1-new.jpg',
        width: 1080,
        height: 1080,
        telegram_file_id: 'old-id',
        telegram_file_key: 'images/banner-b1-old.jpg',
      })
      .where('key', '=', 'b1')
      .execute();
    const user = await createTestUser(testDb.db, { trialEndsAt: new Date('2026-10-29T00:00:00Z') });
    await runOutboxDispatch(ctx(), { user_id: user.userId, kind: 'b1', priority: 'reply' }, first);
    expect(bot.calls[0]?.payload.photo).toBeInstanceOf(InputFile);

    await runOutboxDispatch(
      { ...ctx(), s3: undefined },
      { user_id: user.userId, kind: 'b4', priority: 'reply' },
      first,
    );
    expect(bot.calls[1]?.method).toBe('sendMessage');
  });
});

describe('исходы отправки', () => {
  it('403: бот заблокирован — отметка у identity, уведомление с отказом; дальше отложенные не шлём', async () => {
    const user = await createTestUser(testDb.db);
    await queueNotification(user, 'b3', 'faq');
    bot.respond(() => ({
      error: { error_code: 403, description: 'Forbidden: bot was blocked by the user' },
    }));
    expect(
      await runOutboxDispatch(
        ctx(),
        {
          user_id: user.userId,
          kind: 'b3',
          priority: 'background',
          notification: { kind: 'b3', ref: 'faq' },
        },
        first,
      ),
    ).toEqual({ status: 'skipped', reason: 'blocked' });
    const identity = await testDb.db
      .selectFrom('user_identities')
      .select('bot_blocked_at')
      .where('id', '=', user.identityId)
      .executeTakeFirstOrThrow();
    expect(identity.bot_blocked_at).toEqual(NOW);
    expect(await notification(user, 'b3', 'faq')).toEqual({ sent_at: null, failure: 'blocked' });

    // Заблокирован — отложенное без запроса к Telegram; ответ на апдейт пробуем всё равно.
    bot.respond(defaultResult);
    await queueNotification(user, 'b4', '2026-09-29T00:00:00.000Z');
    expect(
      await runOutboxDispatch(
        ctx(),
        {
          user_id: user.userId,
          kind: 'b4',
          priority: 'background',
          notification: { kind: 'b4', ref: '2026-09-29T00:00:00.000Z' },
        },
        first,
      ),
    ).toEqual({ status: 'skipped', reason: 'blocked' });
    expect(bot.calls).toHaveLength(1);
    await runOutboxDispatch(
      ctx(),
      { user_id: user.userId, kind: 'support', priority: 'reply' },
      first,
    );
    expect(bot.calls).toHaveLength(2);
  });

  it('400 «chat not found» — отказ без повтора; 429 и занятый лимитер — повтор pg-boss', async () => {
    const user = await createTestUser(testDb.db);
    await queueNotification(user, 'invite', 'https://t.me/+x');
    bot.respond(() => ({ error: { error_code: 400, description: 'Bad Request: chat not found' } }));
    expect(
      await runOutboxDispatch(
        ctx(),
        {
          user_id: user.userId,
          kind: 'invite',
          priority: 'transactional',
          invite_link: 'https://t.me/+x',
          notification: { kind: 'invite', ref: 'https://t.me/+x' },
        },
        first,
      ),
    ).toEqual({ status: 'skipped', reason: 'unavailable' });
    expect((await notification(user, 'invite', 'https://t.me/+x')).failure).toBe(
      'unavailable: Bad Request: chat not found',
    );

    bot.respond(() => ({
      error: {
        error_code: 429,
        description: 'Too Many Requests',
        parameters: { retry_after: 120 },
      },
    }));
    await expect(
      runOutboxDispatch(ctx(), { user_id: user.userId, kind: 'support', priority: 'reply' }, first),
    ).rejects.toBeInstanceOf(RateLimitedError);

    limiterAllows = false;
    bot.respond(defaultResult);
    await expect(
      runOutboxDispatch(ctx(), { user_id: user.userId, kind: 'support', priority: 'reply' }, first),
    ).rejects.toBeInstanceOf(SendLimitBusyError);
  });

  it('последняя попытка упала — уведомление с причиной, больше не ставится', async () => {
    const user = await createTestUser(testDb.db);
    await queueNotification(user, 'b3', 'faq');
    bot.respond(() => {
      throw new Error('ECONNRESET');
    });
    const job = {
      user_id: user.userId,
      kind: 'b3',
      priority: 'background',
      notification: { kind: 'b3', ref: 'faq' },
    };
    await expect(runOutboxDispatch(ctx(), job, first)).rejects.toThrow('ECONNRESET');
    expect((await notification(user, 'b3', 'faq')).failure).toBeNull();
    await expect(runOutboxDispatch(ctx(), job, { lastAttempt: true })).rejects.toThrow();
    expect((await notification(user, 'b3', 'faq')).failure).toMatch(/^retries_exhausted/);
  });

  it('нет identity или пользователя; неверная задача — без исключения', async () => {
    const orphan = await testDb.db
      .insertInto('users')
      .defaultValues()
      .returning('id')
      .executeTakeFirstOrThrow();
    expect(
      await runOutboxDispatch(
        ctx(),
        { user_id: orphan.id, kind: 'support', priority: 'reply' },
        first,
      ),
    ).toEqual({ status: 'skipped', reason: 'no_identity' });
    expect(
      await runOutboxDispatch(
        ctx(),
        { user_id: '0192f2a4-0000-7000-8000-00000000000a', kind: 'support', priority: 'reply' },
        first,
      ),
    ).toEqual({ status: 'skipped', reason: 'no_user' });
    expect(await runOutboxDispatch(ctx(), { kind: 'b1' }, first)).toEqual({
      status: 'failed',
      reason: 'invalid_job',
    });
    expect(bot.calls).toEqual([]);
  });
});
