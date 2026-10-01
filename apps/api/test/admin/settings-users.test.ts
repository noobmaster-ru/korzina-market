import type { AdminAuditEntry, AdminPlan, AdminSettings, AdminUser } from '@tema/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadPaywall } from '../../src/paywall.ts';
import {
  type AdminTestContext,
  auditOf,
  createAdminTestContext,
  json,
  type TestAdmin,
} from './helpers.ts';

// Настройки, тариф (PLAN §11, §8.1, §8.2, §8.5), пользователи и журнал — только роль admin.
// Каждая правка настроек и тарифа — `audit_log` с диффом; правка без изменений журнал не пишет.

let t: AdminTestContext;
let admin: TestAdmin;
let cookie: string;

beforeAll(async () => {
  t = await createAdminTestContext();
  admin = await t.createAdmin('admin');
  cookie = await t.login(admin);
});

afterAll(async () => {
  await t?.close();
});

const api = (path: string) => `/api/admin/v1/${path}`;

async function call<T>(
  method: 'GET' | 'PATCH',
  path: string,
  body?: unknown,
  expected = 200,
): Promise<T> {
  const response = await t.request(method, api(path), { cookie, body });
  expect(response.statusCode, `${method} ${path}: ${response.body}`).toBe(expected);
  return json<T>(response);
}

describe('настройки', () => {
  it('значения по умолчанию из миграции', async () => {
    expect(await call<AdminSettings>('GET', 'settings')).toMatchObject({
      // Флаги оплаты выключены до решения админа (§20; миграция settings_and_admin).
      yookassa_enabled_in_bot: false,
      yookassa_enabled_in_miniapp: false,
      stars_enabled: false,
      kzt_markup_percent: 0,
      duplicate_policy: 'refund',
      rate_limit_per_min: 120,
      search_rate_limit_per_min: 30,
      faq_delay_s: 660,
      catalog_version: expect.any(Number),
    });
  });

  it('правка: флаги, наценка numeric, журнал с диффом; действует сразу (шторка оплаты)', async () => {
    const updated = await call<AdminSettings>('PATCH', 'settings', {
      yookassa_enabled_in_miniapp: true,
      kzt_markup_percent: 13.5,
      duplicate_policy: 'extend',
    });
    expect(updated).toMatchObject({
      yookassa_enabled_in_miniapp: true,
      stars_enabled: false,
      kzt_markup_percent: 13.5,
      duplicate_policy: 'extend',
    });
    const [entry] = await auditOf(t.db, { entity: 'app_settings', entityId: null });
    expect(entry).toMatchObject({
      action: 'update',
      actor_id: admin.id,
      diff: {
        yookassa_enabled_in_miniapp: [false, true],
        kzt_markup_percent: [0, 13.5],
        duplicate_policy: ['refund', 'extend'],
      },
    });
    const user = await t.db
      .insertInto('users')
      .defaultValues()
      .returning('id')
      .executeTakeFirstOrThrow();
    expect((await loadPaywall(t.db, user.id)).methods).toEqual(['yookassa']);

    // Та же наценка — без записи в журнал.
    await call('PATCH', 'settings', { kzt_markup_percent: 13.5, stars_enabled: false });
    expect(await auditOf(t.db, { entity: 'app_settings', entityId: null })).toHaveLength(1);
    await call('PATCH', 'settings', {
      yookassa_enabled_in_miniapp: false,
      duplicate_policy: 'refund',
    });
  });

  it('неверные значения — 400 с полями', async () => {
    const response = await t.request('PATCH', api('settings'), {
      cookie,
      body: { kzt_markup_percent: 12.345, rate_limit_per_min: 0, catalog_version: 5 },
    });
    expect(response.statusCode).toBe(400);
    expect(json(response)).toMatchObject({
      error: {
        code: 'bad_request',
        fields: { kzt_markup_percent: expect.any(String), rate_limit_per_min: expect.any(String) },
      },
    });
    // Тексты полей — по-русски (локаль zod в src/app.ts), их видит модератор в форме.
    const { fields } = json<{ error: { fields: Record<string, string> } }>(response).error;
    for (const message of Object.values(fields)) expect(message).toMatch(/[а-яё]/i);
    expect(fields.rate_limit_per_min).toMatch(/^Слишком маленькое значение/);
  });

  it('catalog_version из тела игнорируется (только чтение)', async () => {
    const before = await call<AdminSettings>('GET', 'settings');
    const after = await call<AdminSettings>('PATCH', 'settings', {
      catalog_version: before.catalog_version + 100,
    });
    expect(after.catalog_version).toBe(before.catalog_version);
  });

  it('старый флаг Stars не возвращается как включённый; включить оплату через PATCH нельзя', async () => {
    await t.db.updateTable('app_settings').set({ stars_enabled: true }).execute();
    expect((await call<AdminSettings>('GET', 'settings')).stars_enabled).toBe(false);
    const response = await t.request('PATCH', api('settings'), {
      cookie,
      body: { stars_enabled: true },
    });
    expect(response.statusCode).toBe(400);
    expect(json(response)).toMatchObject({
      error: { fields: { stars_enabled: expect.any(String) } },
    });
    await t.db.updateTable('app_settings').set({ stars_enabled: false }).execute();
  });
});

describe('тариф', () => {
  it('список и правка цен: журнал; шторка оплаты берёт новые цены', async () => {
    const list = await call<{ items: AdminPlan[]; total: number }>('GET', 'plans');
    expect(list.total).toBe(1);
    const plan = list.items[0] as AdminPlan;
    expect(plan).toMatchObject({
      price_rub: 49_900,
      price_xtr: 299,
      trial_days: 30,
      is_active: true,
    });

    const updated = await call<AdminPlan>('PATCH', `plans/${plan.id}`, {
      price_rub: 59_900,
      price_xtr: 349,
      trial_days: 14,
    });
    expect(updated).toMatchObject({ price_rub: 59_900, price_xtr: 299, trial_days: 14 });
    expect((await auditOf(t.db, { entity: 'plans', entityId: plan.id })).at(-1)).toMatchObject({
      action: 'update',
      diff: { price_rub: [49_900, 59_900], trial_days: [30, 14] },
    });
    const user = await t.db
      .insertInto('users')
      .defaultValues()
      .returning('id')
      .executeTakeFirstOrThrow();
    expect((await loadPaywall(t.db, user.id)).plan).toMatchObject({
      price_rub: 59_900,
      price_xtr: 299,
    });

    expect(await call<AdminPlan>('GET', `plans/${plan.id}`)).toMatchObject({ price_rub: 59_900 });
  });

  it('период, название и подпись тарифа — только чтение: поля тела отбрасываются (§8.1, §11)', async () => {
    const [plan] = (await call<{ items: AdminPlan[] }>('GET', 'plans')).items;
    const before = await call<AdminPlan>('GET', `plans/${plan?.id}`);
    const updated = await call<AdminPlan>('PATCH', `plans/${plan?.id}`, {
      period_days: 7,
      title: 'Другое',
      period_label: '/нед',
    });
    expect(updated).toMatchObject({
      period_days: before.period_days,
      title: before.title,
      period_label: before.period_label,
    });
    expect(updated.updated_at).toBe(before.updated_at);
  });

  it('выключить действующий тариф нельзя — 409 с полем is_active', async () => {
    const [plan] = (await call<{ items: AdminPlan[] }>('GET', 'plans')).items;
    const response = await t.request('PATCH', api(`plans/${plan?.id}`), {
      cookie,
      body: { is_active: false },
    });
    expect(response.statusCode).toBe(409);
    expect(json(response)).toMatchObject({
      error: { code: 'conflict', fields: { is_active: expect.any(String) } },
    });
    expect((await call<AdminPlan>('GET', `plans/${plan?.id}`)).is_active).toBe(true);
  });

  it('включить второй тариф — 409 (один действующий)', async () => {
    const second = await t.db
      .insertInto('plans')
      .values({
        title: 'Старый',
        period_label: '/мес',
        price_rub: 39_900,
        price_xtr: 250,
        trial_days: 30,
        period_days: 30,
        is_active: false,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    const response = await t.request('PATCH', api(`plans/${second.id}`), {
      cookie,
      body: { is_active: true },
    });
    expect(response.statusCode).toBe(409);
    expect(json(response)).toMatchObject({
      error: { code: 'conflict', fields: { is_active: expect.any(String) } },
    });
    expect((await call<{ total: number }>('GET', 'plans')).total).toBe(2);
  });

  it('несуществующий тариф — 404', async () => {
    const response = await t.request('PATCH', api('plans/0190aaaa-0000-7000-8000-000000000000'), {
      cookie,
      body: { price_xtr: 1 },
    });
    expect(response.statusCode).toBe(404);
  });
});

describe('пользователи', () => {
  async function seedUser(options: {
    externalId: number;
    username: string | null;
    trialEndsAt?: Date | null;
  }) {
    const user = await t.db
      .insertInto('users')
      .values({
        trial_started_at: options.trialEndsAt
          ? new Date(options.trialEndsAt.getTime() - 30 * 86_400_000)
          : null,
        trial_ends_at: options.trialEndsAt ?? null,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await t.db
      .insertInto('user_identities')
      .values({
        user_id: user.id,
        platform: 'telegram',
        external_id: options.externalId,
        username: options.username,
        first_name: 'Иван',
        bot_started_at: options.trialEndsAt ? new Date() : null,
      })
      .execute();
    return user.id;
  }

  it('поиск по Telegram id и username (с @, без учёта регистра, по началу)', async () => {
    const inTrial = await seedUser({
      externalId: 7_000_000_001,
      username: 'Shop_Lover',
      trialEndsAt: new Date(t.clock.now.getTime() + 5 * 86_400_000),
    });
    const expired = await seedUser({
      externalId: 7_000_000_002,
      username: 'shopper',
      trialEndsAt: new Date(t.clock.now.getTime() - 86_400_000),
    });
    const never = await seedUser({ externalId: 7_000_000_003, username: null });

    type Page = { items: AdminUser[]; total: number };
    const byId = await call<Page>('GET', 'users?q=7000000001');
    expect(byId.items.map((user) => user.id)).toEqual([inTrial]);
    expect(byId.items[0]).toMatchObject({
      platform: 'telegram',
      external_id: 7_000_000_001,
      username: 'Shop_Lover',
      access_state: 'trial',
      access_until: expect.any(String),
    });

    const byName = await call<Page>(
      'GET',
      `users?q=${encodeURIComponent('@SHOP')}&_sort=created_at`,
    );
    expect(byName.items.map((user) => user.id).sort()).toEqual([inTrial, expired].sort());
    expect(byName.total).toBe(2);
    expect(byName.items.find((user) => user.id === expired)).toMatchObject({
      access_state: 'inactive',
    });

    // Подстрока не с начала — не находит (поиск по началу username).
    expect((await call<Page>('GET', 'users?q=lover')).total).toBe(0);

    // Оплаченная подписка — доступ `paid` и в списке, и в карточке (этап 5.1).
    const plan = await t.db
      .selectFrom('plans')
      .select('id')
      .where('is_active', '=', true)
      .executeTakeFirstOrThrow();
    const periodEnd = new Date(t.clock.now.getTime() + 20 * 86_400_000);
    await t.db
      .insertInto('subscriptions')
      .values({
        user_id: expired,
        plan_id: plan.id,
        provider: 'stars',
        auto_renew: false,
        current_period_start: new Date(t.clock.now.getTime() - 10 * 86_400_000),
        current_period_end: periodEnd,
        price_amount: 299,
        price_currency: 'XTR',
        period_days: 30,
      })
      .execute();
    const paidPage = await call<Page>('GET', 'users?q=shopper');
    expect(paidPage.items[0]).toMatchObject({
      access_state: 'paid',
      access_until: periodEnd.toISOString(),
    });
    expect(await call<AdminUser>('GET', `users/${expired}`)).toMatchObject({
      access_state: 'paid',
    });

    const one = await call<AdminUser>('GET', `users/${never}`);
    expect(one).toMatchObject({
      access_state: 'inactive',
      access_until: null,
      trial_started_at: null,
      bot_started_at: null,
    });
    expect((await call<Page>('GET', 'users?_start=0&_end=2')).items).toHaveLength(2);
  });

  it('несуществующий — 404', async () => {
    const response = await t.request('GET', api('users/0190aaaa-0000-7000-8000-000000000000'), {
      cookie,
    });
    expect(response.statusCode).toBe(404);
  });
});

describe('журнал', () => {
  it('фильтры по сущности и автору; автор с email; системные записи без автора', async () => {
    const moderator = await t.createAdmin('moderator');
    const session = await t.login(moderator);
    const created = json<{ id: string }>(
      await t.request('POST', api('categories'), { cookie: session, body: { title: 'Журнал' } }),
    );
    type Page = { items: AdminAuditEntry[]; total: number };
    const page = await call<Page>(
      'GET',
      `audit?entity=categories&entity_id=${created.id}&_sort=created_at&_order=desc`,
    );
    expect(page.total).toBe(1);
    expect(page.items[0]).toMatchObject({
      action: 'create',
      entity: 'categories',
      entity_id: created.id,
      actor: { id: moderator.id, email: moderator.email },
      ip: '127.0.0.1',
      diff: { title: [null, 'Журнал'] },
    });

    const byActor = await call<Page>('GET', `audit?actor_id=${moderator.id}`);
    expect(byActor.items.map((entry) => entry.action)).toEqual(['login', 'create']);

    // Создание админа через CLI-модуль — запись системы (actor = null).
    const system = await call<Page>('GET', `audit?entity=admin_users&entity_id=${moderator.id}`);
    expect(system.items[0]).toMatchObject({ action: 'create', actor: null });
    // В журнале нет секретов входа.
    expect(JSON.stringify(system.items)).not.toMatch(/password|totp_secret/);
  });
});
