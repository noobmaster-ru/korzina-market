import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  bearerAuthorization,
  bootstrapResponseSchema,
  bootstrapRoute,
  defineRoute,
  ERROR_CODES,
  ERROR_HTTP_STATUS,
  errorBody,
  errorResponseSchema,
  healthResponseSchema,
  parseAuthorization,
  routes,
  tmaAuthorization,
} from '../src/index.ts';

const TOKEN = 'kZ3vT9qX2mW7pL4nR8sY1bC6dF0gH5jK-_aE3uI9oPq';

/** Пример ответа bootstrap в том виде, в каком он идёт по проводу. */
const BOOTSTRAP_EXAMPLE = {
  session: { token: TOKEN, expires_at: '2026-09-27T12:00:00.000Z' },
  user: {
    id: '01926f3e-8c2a-7b3e-9f4a-1234567890ab',
    currency: 'RUB',
    identity: {
      platform: 'telegram',
      username: 'vdkfrost',
      first_name: 'Vladislav',
      last_name: null,
      language_code: 'ru',
    },
  },
  bot_started: false,
  allows_write_to_pm: true,
};

describe('bootstrap', () => {
  it('парсит пример ответа', () => {
    expect(bootstrapResponseSchema.parse(BOOTSTRAP_EXAMPLE)).toEqual(BOOTSTRAP_EXAMPLE);
  });

  it('срезает поля, которых нет в контракте (например, external_id)', () => {
    const withExtra = {
      ...BOOTSTRAP_EXAMPLE,
      user: {
        ...BOOTSTRAP_EXAMPLE.user,
        identity: { ...BOOTSTRAP_EXAMPLE.user.identity, external_id: '279058397' },
      },
    };
    const parsed = bootstrapResponseSchema.parse(withExtra);
    expect(parsed.user.identity).not.toHaveProperty('external_id');
  });

  it('отвергает неверную валюту, платформу, id и дату', () => {
    const bad = [
      { ...BOOTSTRAP_EXAMPLE, user: { ...BOOTSTRAP_EXAMPLE.user, currency: 'USD' } },
      { ...BOOTSTRAP_EXAMPLE, user: { ...BOOTSTRAP_EXAMPLE.user, id: '42' } },
      {
        ...BOOTSTRAP_EXAMPLE,
        user: {
          ...BOOTSTRAP_EXAMPLE.user,
          identity: { ...BOOTSTRAP_EXAMPLE.user.identity, platform: 'vk' },
        },
      },
      { ...BOOTSTRAP_EXAMPLE, session: { token: TOKEN, expires_at: 'tomorrow' } },
      { ...BOOTSTRAP_EXAMPLE, session: { token: 'short', expires_at: '2026-09-27T12:00:00Z' } },
    ];
    for (const value of bad) {
      expect(bootstrapResponseSchema.safeParse(value).success).toBe(false);
    }
  });

  it('маршрут: initData, без requiresAccess, 401 в едином формате ошибки', () => {
    expect(bootstrapRoute).toMatchObject({
      method: 'GET',
      path: '/api/v1/bootstrap',
      auth: 'init_data',
      requiresAccess: false,
    });
    expect(bootstrapRoute.schema.response[401]).toBe(errorResponseSchema);
  });
});

describe('health', () => {
  it('парсит пример ответа', () => {
    const example = { status: 'fail', checks: { postgres: 'ok', valkey: 'fail' } };
    expect(healthResponseSchema.parse(example)).toEqual(example);
  });
});

describe('ошибки', () => {
  it('единый формат { error: { code, message } }', () => {
    const body = errorBody('init_data_expired', 'auth_date старше порога');
    expect(errorResponseSchema.parse(body)).toEqual({
      error: { code: 'init_data_expired', message: 'auth_date старше порога' },
    });
    expect(errorResponseSchema.safeParse({ error: { code: 'teapot', message: '' } }).success).toBe(
      false,
    );
  });

  it('у каждого кода есть HTTP-статус; 402 — payment_required', () => {
    expect(Object.keys(ERROR_HTTP_STATUS).sort()).toEqual([...ERROR_CODES].sort());
    expect(ERROR_HTTP_STATUS.payment_required).toBe(402);
    expect(ERROR_HTTP_STATUS.init_data_invalid).toBe(401);
    expect(ERROR_HTTP_STATUS.init_data_expired).toBe(401);
  });
});

describe('Authorization', () => {
  it('tma <initDataRaw> туда и обратно', () => {
    const raw = 'user=%7B%22id%22%3A1%7D&auth_date=1790427091&hash=abc';
    expect(parseAuthorization(tmaAuthorization(raw))).toEqual({ scheme: 'tma', initDataRaw: raw });
  });

  it('Bearer <token> туда и обратно, схема без учёта регистра', () => {
    expect(parseAuthorization(bearerAuthorization(TOKEN))).toEqual({
      scheme: 'bearer',
      token: TOKEN,
    });
    expect(parseAuthorization(`bearer ${TOKEN}`)).toEqual({ scheme: 'bearer', token: TOKEN });
    expect(parseAuthorization(`TMA a=1`)).toEqual({ scheme: 'tma', initDataRaw: 'a=1' });
  });

  it('всё остальное → null (сервер отвечает 401)', () => {
    for (const header of [
      undefined,
      null,
      '',
      'tma',
      'tma ',
      'Basic dXNlcjpwYXNz',
      'Bearer short',
      `Bearer ${TOKEN} extra`,
      `Bearer ${TOKEN}!`,
    ]) {
      expect(parseAuthorization(header), String(header)).toBeNull();
    }
  });
});

describe('defineRoute', () => {
  const ok = z.object({ ok: z.boolean() });

  it('requiresAccess требует сессию и ответ 402', () => {
    expect(() =>
      defineRoute({
        method: 'GET',
        path: '/api/v1/suppliers',
        auth: 'init_data',
        requiresAccess: true,
        schema: { response: { 200: ok, 402: errorResponseSchema } },
      }),
    ).toThrow(/session/);
    expect(() =>
      defineRoute({
        method: 'GET',
        path: '/api/v1/suppliers',
        auth: 'session',
        requiresAccess: true,
        schema: { response: { 200: ok } },
      }),
    ).toThrow(/402/);
    expect(
      defineRoute({
        method: 'GET',
        path: '/api/v1/suppliers',
        auth: 'session',
        requiresAccess: true,
        schema: { response: { 200: ok, 402: errorResponseSchema } },
      }).requiresAccess,
    ).toBe(true);
  });

  it('путь только под /api/', () => {
    expect(() =>
      defineRoute({
        method: 'GET',
        // @ts-expect-error — тип тоже не пускает путь вне /api/
        path: '/v1/x',
        auth: 'none',
        requiresAccess: false,
        schema: { response: { 200: ok } },
      }),
    ).toThrow(/\/api\//);
  });

  it('реестр маршрутов этапа 0: ни один не требует доступа', () => {
    expect(Object.values(routes).map((r) => [r.path, r.requiresAccess])).toEqual([
      ['/api/health', false],
      ['/api/v1/bootstrap', false],
    ]);
  });
});
