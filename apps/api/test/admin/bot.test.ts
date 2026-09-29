import type { AdminBotBanner, AdminBotText, AdminSettings } from '@tema/contracts';
import { BOT_TEXT_KEYS, BOT_TEXTS } from '@tema/telegram';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AdminTestContext,
  auditOf,
  createAdminTestContext,
  json,
  type TestAdmin,
} from './helpers.ts';

// Тексты и баннеры бота в админке (PLAN §7.1, §11, §12.8; этап 4.2): реестр и тексты по
// умолчанию — @tema/telegram, в `bot_texts` — только правки; баннеры — как картинка плитки.
// Роли — как у FAQ приложения (admin и moderator). Контакт поддержки — в «Настройках».

let t: AdminTestContext;
let moderator: TestAdmin;
let cookie: string;
let adminCookie: string;

beforeAll(async () => {
  t = await createAdminTestContext();
  moderator = await t.createAdmin('moderator');
  cookie = await t.login(moderator);
  adminCookie = await t.login(await t.createAdmin('admin'));
});

afterAll(async () => {
  await t?.close();
});

const api = (path: string) => `/api/admin/v1/${path}`;

async function call<T>(
  method: 'GET' | 'PUT' | 'DELETE' | 'PATCH',
  path: string,
  body?: unknown,
  expected = 200,
  session = cookie,
): Promise<T> {
  const response = await t.request(method, api(path), { cookie: session, body });
  expect(response.statusCode, `${method} ${path}: ${response.body}`).toBe(expected);
  return json<T>(response);
}

const text = async (key: string) =>
  (await call<{ items: AdminBotText[] }>('GET', 'bot/texts')).items.find(
    (item) => item.key === key,
  );

describe('тексты бота', () => {
  it('список — весь реестр: тексты по умолчанию, плейсхолдеры с описанием, слоты баннеров', async () => {
    const { items } = await call<{ items: AdminBotText[] }>('GET', 'bot/texts');
    expect(items.map((item) => item.key)).toEqual(BOT_TEXT_KEYS);
    expect(items.every((item) => item.is_default && item.updated_at === null)).toBe(true);
    const b4 = items.find((item) => item.key === 'b4');
    expect(b4).toMatchObject({
      group: 'messages',
      format: 'html',
      max_length: 1024,
      banner: 'b4',
      body: BOT_TEXTS.b4.default,
      default_body: BOT_TEXTS.b4.default,
    });
    expect(b4?.placeholders.map((placeholder) => placeholder.name)).toEqual([
      'PRICE',
      'SUPPLIERS',
      'PRODUCTS',
    ]);
    expect(items.find((item) => item.key === 'button.profile')).toMatchObject({
      group: 'buttons',
      format: 'plain',
      banner: null,
    });
  });

  it('правка: хранится правкой, журнал с текстом до и после, версия каталога не меняется', async () => {
    const version = await t.catalogVersion();
    const body = 'Возникли вопросы? Пишите — {SUPPORT}';
    const saved = await call<AdminBotText>('PUT', 'bot/texts/support', { body });
    expect(saved).toMatchObject({ key: 'support', body, is_default: false });
    expect(saved.updated_at).not.toBeNull();
    expect(await text('support')).toMatchObject({ body, is_default: false });
    const [entry] = await auditOf(t.db, { entity: 'bot_texts', entityId: 'support' });
    expect(entry).toMatchObject({
      action: 'update',
      actor_id: moderator.id,
      diff: { body: [BOT_TEXTS.support.default, body] },
    });
    expect(await t.catalogVersion()).toBe(version);

    // Тот же текст ещё раз — без записи в журнал.
    await call('PUT', 'bot/texts/support', { body });
    expect(await auditOf(t.db, { entity: 'bot_texts', entityId: 'support' })).toHaveLength(1);

    // Текст по умолчанию правкой не хранится.
    const back = await call<AdminBotText>('PUT', 'bot/texts/support', {
      body: BOT_TEXTS.support.default,
    });
    expect(back).toMatchObject({ is_default: true, updated_at: null });
    expect(await t.db.selectFrom('bot_texts').selectAll().execute()).toEqual([]);
  });

  it('правка и сброс профиля бота ставят bot.profile_sync, сообщения — нет', async () => {
    const count = async () => (await t.queued('bot.profile_sync')).length;
    const before = await count();
    await call('PUT', 'bot/texts/profile.menu_button', { body: 'Каталог' });
    expect(await count()).toBe(before + 1);
    await call('DELETE', 'bot/texts/profile.menu_button');
    expect(await count()).toBe(before + 2);
    await call('PUT', 'bot/texts/b3', { body: 'FAQ' });
    await call('DELETE', 'bot/texts/b3');
    expect(await count()).toBe(before + 2);
  });

  it('«Сбросить» удаляет правку и пишет журнал; без правки — только ответ', async () => {
    await call('PUT', 'bot/texts/button.profile', { body: '👤 Мой профиль' });
    const reset = await call<AdminBotText>('DELETE', 'bot/texts/button.profile');
    expect(reset).toMatchObject({ body: BOT_TEXTS['button.profile'].default, is_default: true });
    const log = await auditOf(t.db, { entity: 'bot_texts', entityId: 'button.profile' });
    expect(log.map((entry) => entry.action)).toEqual(['update', 'reset']);
    await call('DELETE', 'bot/texts/button.profile');
    expect(await auditOf(t.db, { entity: 'bot_texts', entityId: 'button.profile' })).toHaveLength(
      2,
    );
  });

  it('проверка Telegram: разметка, чужие плейсхолдеры, длина — 400 с полем body', async () => {
    const reject = async (key: string, body: string) => {
      const response = await t.request('PUT', api(`bot/texts/${key}`), { cookie, body: { body } });
      expect(response.statusCode, response.body).toBe(400);
      return json<{ error: { code: string; fields: { body: string } } }>(response).error;
    };
    expect(await reject('b3', 'Ответы\n<b>жирный')).toMatchObject({
      code: 'bad_request',
      fields: { body: 'строка 2: <b> не закрыт' },
    });
    expect((await reject('b3', 'FAQ {SUPPORT} 1 < 2')).fields.body).toBe(
      'плейсхолдер {SUPPORT} здесь не подставляется — в этом тексте их нет; строка 1: символ < пишется как &lt;',
    );
    expect((await reject('b4', 'x'.repeat(1025))).fields.body).toMatch(/^длиннее 1024 символов/);
    expect((await reject('button.support', 'Тех\nподдержка')).fields.body).toBe(
      'здесь не бывает переносов строк',
    );
    expect(await t.db.selectFrom('bot_texts').selectAll().execute()).toEqual([]);
  });

  it('неизвестный ключ — 404; без сессии — 401', async () => {
    const missing = await t.request('PUT', api('bot/texts/b9'), { cookie, body: { body: 'x' } });
    expect(missing.statusCode).toBe(404);
    expect((await t.request('GET', api('bot/texts'))).statusCode).toBe(401);
  });
});

describe('баннеры бота', () => {
  it('слоты из миграций: B1, B4 и B6 — 1:1, B3 — 16:9, картинок нет', async () => {
    const { items } = await call<{ items: AdminBotBanner[] }>('GET', 'bot/banners');
    expect(
      items.map(({ key, aspect, image, image_pending }) => ({ key, aspect, image, image_pending })),
    ).toEqual([
      { key: 'b1', aspect: '1:1', image: null, image_pending: false },
      { key: 'b3', aspect: '16:9', image: null, image_pending: false },
      { key: 'b4', aspect: '1:1', image: null, image_pending: false },
      { key: 'b6', aspect: '1:1', image: null, image_pending: false },
    ]);
  });

  it('загрузка: ожидание и задача images.process в одной транзакции, журнал', async () => {
    const response = await t.request('PUT', api('bot/banners/b1/image'), {
      cookie,
      body: { upload_key: 'uploads/banner-b1.jpg' },
    });
    expect(response.statusCode, response.body).toBe(202);
    expect(json(response)).toEqual({ status: 'processing' });
    expect(await t.jobs()).toContainEqual({
      target: 'bot_banner',
      banner: 'b1',
      upload_key: 'uploads/banner-b1.jpg',
    });
    const { items } = await call<{ items: AdminBotBanner[] }>('GET', 'bot/banners');
    expect(items.find((item) => item.key === 'b1')?.image_pending).toBe(true);
    const [entry] = await auditOf(t.db, { entity: 'bot_assets', entityId: 'b1' });
    expect(entry).toMatchObject({
      action: 'image_upload',
      diff: { upload_key: 'uploads/banner-b1.jpg' },
    });
  });

  it('обработанный баннер — превью imgproxy; удаление снимает картинку и кэш file_id', async () => {
    await t.db
      .updateTable('bot_assets')
      .set({
        s3_key: 'images/banner-b3.jpg',
        width: 1280,
        height: 720,
        telegram_file_id: 'AgACAgIAAxkBAAI',
        telegram_file_key: 'images/banner-b3.jpg',
      })
      .where('key', '=', 'b3')
      .execute();
    const { items } = await call<{ items: AdminBotBanner[] }>('GET', 'bot/banners');
    const b3 = items.find((item) => item.key === 'b3');
    expect(b3).toMatchObject({ width: 1280, height: 720, image_pending: false });
    expect(b3?.image?.webp.x3).toMatch(/^\/img\/.+\/supplier-hero:x3\//);

    const removed = await call<AdminBotBanner>('DELETE', 'bot/banners/b3/image');
    expect(removed).toMatchObject({ image: null, width: null, height: null, image_pending: false });
    expect(
      await t.db
        .selectFrom('bot_assets')
        .select(['s3_key', 'telegram_file_id', 'telegram_file_key'])
        .where('key', '=', 'b3')
        .executeTakeFirstOrThrow(),
    ).toEqual({ s3_key: null, telegram_file_id: null, telegram_file_key: null });
    const log = await auditOf(t.db, { entity: 'bot_assets', entityId: 'b3' });
    expect(log.map((entry) => entry.action)).toEqual(['image_remove']);
  });

  it('неизвестный слот — 404, ключ не из uploads/ — 400', async () => {
    const missing = await t.request('PUT', api('bot/banners/b9/image'), {
      cookie,
      body: { upload_key: 'uploads/x.jpg' },
    });
    expect(missing.statusCode).toBe(404);
    const invalid = await t.request('PUT', api('bot/banners/b4/image'), {
      cookie,
      body: { upload_key: 'images/x.jpg' },
    });
    expect(invalid.statusCode).toBe(400);
  });
});

describe('контакт поддержки в «Настройках»', () => {
  it('по умолчанию — из миграции; «@» можно писать, хранится без него; null — без контакта', async () => {
    const settings = (session: string) =>
      call<AdminSettings>('GET', 'settings', undefined, 200, session);
    expect((await settings(adminCookie)).support_username).toBe('noobmaster_rus');
    const updated = await call<AdminSettings>(
      'PATCH',
      'settings',
      { support_username: '@tema_help' },
      200,
      adminCookie,
    );
    expect(updated.support_username).toBe('tema_help');
    const bad = await t.request('PATCH', api('settings'), {
      cookie: adminCookie,
      body: { support_username: 'bad name' },
    });
    expect(bad.statusCode).toBe(400);
    expect(json(bad)).toMatchObject({
      error: { fields: { support_username: expect.any(String) } },
    });
    expect(
      (await call<AdminSettings>('PATCH', 'settings', { support_username: null }, 200, adminCookie))
        .support_username,
    ).toBeNull();
    // Модератор настроек не видит (только admin).
    expect((await t.request('GET', api('settings'), { cookie })).statusCode).toBe(403);
  });
});
