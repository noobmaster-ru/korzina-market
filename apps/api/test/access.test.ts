import {
  bearerAuthorization,
  bootstrapResponseSchema,
  errorResponseSchema,
  paymentRequiredResponseSchema,
  tmaAuthorization,
} from '@tema/contracts';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createTestContext,
  paidHandlerCalls,
  paidRoute,
  randomTelegramUser,
  signUser,
  type TestContext,
} from './helpers.ts';

// Проверка доступа на маршрутах с `requiresAccess` (§6.2, правила paywall 1, 3, 5; §8.1).

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestContext();
});

afterAll(async () => {
  await ctx?.close();
});

beforeEach(async () => {
  await ctx.db
    .updateTable('app_settings')
    .set({ yookassa_enabled_in_miniapp: true, stars_enabled: true })
    .execute();
});

async function signIn() {
  const response = await ctx.app.inject({
    method: 'GET',
    url: '/api/v1/bootstrap',
    headers: { authorization: tmaAuthorization(signUser(randomTelegramUser())) },
  });
  expect(response.statusCode).toBe(200);
  const body = bootstrapResponseSchema.parse(response.json());
  return { token: body.session.token, userId: body.user.id };
}

function paid(token: string) {
  return ctx.app.inject({
    method: 'GET',
    url: paidRoute.path,
    headers: { authorization: bearerAuthorization(token) },
  });
}

async function setTrial(userId: string, startedDaysAgo: number, days = 30) {
  await sql`
    UPDATE users
    SET trial_started_at = now() - make_interval(days => ${startedDaysAgo}),
        trial_ends_at = now() - make_interval(days => ${startedDaysAgo}) + make_interval(days => ${days})
    WHERE id = ${userId}
  `.execute(ctx.db);
}

describe('маршрут с requiresAccess', () => {
  it('без доступа (триала не было) → 402 с данными шторки оплаты, обработчик не вызван', async () => {
    const { token } = await signIn();
    const before = paidHandlerCalls.count;
    const response = await paid(token);

    expect(response.statusCode).toBe(402);
    expect(response.headers['cache-control']).toBe('private, no-store');
    const body = paymentRequiredResponseSchema.parse(response.json());
    expect(body.error.code).toBe('payment_required');
    expect(body.paywall).toEqual({
      plan: {
        title: 'Подписка ТЕМА',
        period_label: '/мес',
        price_rub: 49900,
        price_xtr: 299,
        period_days: 30,
        trial_days: 30,
      },
      methods: ['yookassa', 'stars'],
      email_form_required: true,
    });
    expect(paidHandlerCalls.count).toBe(before);
  });

  it('идёт триал → 200, private, no-store; request.access заполнен', async () => {
    const { token, userId } = await signIn();
    await setTrial(userId, 1);
    const response = await paid(token);

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('private, no-store');
    const body = response.json() as { state: string; until: string };
    expect(body.state).toBe('trial');
    expect(Date.parse(body.until)).toBeGreaterThan(Date.now() + 28 * 86_400_000);
  });

  it('триал закончился → 402', async () => {
    const { token, userId } = await signIn();
    await setTrial(userId, 31);
    expect((await paid(token)).statusCode).toBe(402);
  });

  it('триал закончился, подписка оплачена → 200, state paid; в запасе на продление — тоже (этап 5.1)', async () => {
    const telegramUser = randomTelegramUser();
    const first = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/bootstrap',
      headers: { authorization: tmaAuthorization(signUser(telegramUser)) },
    });
    const signedIn = bootstrapResponseSchema.parse(first.json());
    const token = signedIn.session.token;
    const userId = signedIn.user.id;
    await setTrial(userId, 40);
    const plan = await ctx.db
      .selectFrom('plans')
      .select('id')
      .where('is_active', '=', true)
      .executeTakeFirstOrThrow();
    const insert = (end: string, autoRenew: boolean) =>
      sql`
        INSERT INTO subscriptions (user_id, plan_id, provider, auto_renew, current_period_start,
          current_period_end, price_amount, price_currency, period_days)
        VALUES (${userId}, ${plan.id}, 'stars', ${autoRenew}, now() - interval '30 days',
          now() + ${end}::interval, 299, 'XTR', 30)
        RETURNING id
      `.execute(ctx.db);
    // Период кончился час назад, автопродление идёт — доступ держится (запас 24 ч).
    const { rows } = await insert('-1 hour', true);
    const response = await paid(token);
    expect(response.statusCode).toBe(200);
    expect((response.json() as { state: string }).state).toBe('paid');
    // В bootstrap `until` — когда доступ кончится на самом деле (с запасом): клиент сверяет его
    // с часами и не покажет карточку подписки, пока идёт продление.
    const boot = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/bootstrap',
      headers: { authorization: tmaAuthorization(signUser(telegramUser)) },
    });
    const access = bootstrapResponseSchema.parse(boot.json()).access;
    expect(access.state).toBe('paid');
    expect(Date.parse(access.until ?? '')).toBeGreaterThan(Date.now() + 22 * 3_600_000);
    // Без автопродления запаса нет.
    await sql`UPDATE subscriptions SET auto_renew = false WHERE id = ${(rows[0] as { id: string }).id}`.execute(
      ctx.db,
    );
    expect((await paid(token)).statusCode).toBe(402);
    await insert('10 days', false);
    expect((await paid(token)).statusCode).toBe(200);
  });

  it('без сессии → 401 раньше проверки доступа', async () => {
    const response = await ctx.app.inject({ method: 'GET', url: paidRoute.path });
    expect(response.statusCode).toBe(401);
    expect(errorResponseSchema.parse(response.json()).error.code).toBe('unauthorized');
  });

  it('способы оплаты — по флагам §8.2, форма — пока нет email или согласий (§8.3 п. 1)', async () => {
    const { token, userId } = await signIn();
    await ctx.db
      .updateTable('app_settings')
      .set({ yookassa_enabled_in_miniapp: false, yookassa_enabled_in_bot: true })
      .execute();
    await ctx.db
      .updateTable('users')
      .set({ email: 'buyer@example.ru' })
      .where('id', '=', userId)
      .execute();

    const body = paymentRequiredResponseSchema.parse((await paid(token)).json());
    expect(body.paywall.methods).toEqual(['stars']);
    // Email есть, согласий нет — форма нужна.
    expect(body.paywall.email_form_required).toBe(true);
    const form = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/billing/checkout-data',
      headers: { authorization: bearerAuthorization(token) },
      payload: {
        email: 'buyer@example.ru',
        accept_offer_autopay: true,
        accept_pd_processing: true,
      },
    });
    expect(form.statusCode).toBe(200);
    const after = paymentRequiredResponseSchema.parse((await paid(token)).json());
    expect(after.paywall.email_form_required).toBe(false);

    await ctx.db.updateTable('app_settings').set({ stars_enabled: false }).execute();
    const none = paymentRequiredResponseSchema.parse((await paid(token)).json());
    expect(none.paywall.methods).toEqual([]);
  });
});
