import {
  adminLoginBodySchema,
  adminLoginRoute,
  adminLogoutRoute,
  adminMeRoute,
} from '@tema/contracts';
import { describe, expect, it } from 'vitest';
import { createAuthProvider, LOGIN_PATH } from '../src/api/auth-provider.ts';
import { AdminApiError, createAdminHttp } from '../src/api/http.ts';
import { apiError, fakeFetch, ids, json, type RecordedRequest } from './helpers.ts';

const admin = { id: ids.a, email: 'moder@example.ru', role: 'moderator' as const };

function setup(respond: (request: RecordedRequest) => Response | Promise<Response>) {
  const api = fakeFetch(respond);
  let now = 1_000_000;
  const auth = createAuthProvider(createAdminHttp({ fetch: api.fetch }), { now: () => now });
  return {
    auth,
    requests: api.requests,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('login', () => {
  it('POST /auth/login с email в нижнем регистре; успех — на главную', async () => {
    const { auth, requests } = setup(() => json(200, { admin }));
    const result = await auth.login({
      email: ' Moder@Example.RU ',
      password: 'secret',
      totp: '123456',
    });
    expect(result).toEqual({ success: true, redirectTo: '/' });
    expect(requests[0]?.method).toBe(adminLoginRoute.method);
    expect(requests[0]?.path).toBe(adminLoginRoute.path);
    expect(requests[0]?.body).toEqual({
      email: 'moder@example.ru',
      password: 'secret',
      totp: '123456',
    });
    expect(adminLoginBodySchema.safeParse(requests[0]?.body).success).toBe(true);
  });

  it('после входа check и getIdentity не ходят в API повторно (ответ входа в кэше)', async () => {
    const { auth, requests } = setup(() => json(200, { admin }));
    await auth.login({ email: admin.email, password: 'p', totp: '000000' });
    await expect(auth.check()).resolves.toEqual({ authenticated: true });
    await expect(auth.getIdentity?.()).resolves.toMatchObject({
      email: admin.email,
      role: 'moderator',
      name: admin.email,
    });
    expect(requests).toHaveLength(1);
  });

  it('неверные данные — одно сообщение без уточнений', async () => {
    const { auth } = setup(() => apiError(401, 'invalid_credentials'));
    const result = await auth.login({ email: admin.email, password: 'bad', totp: '111111' });
    expect(result.success).toBe(false);
    expect(result.error?.message).toBe('Неверный email, пароль или код из приложения');
  });

  it('перебор — 429: срок блокировки из Retry-After', async () => {
    const { auth } = setup(() => {
      const response = apiError(429, 'rate_limited');
      response.headers.set('Retry-After', '840');
      return response;
    });
    const result = await auth.login({ email: admin.email, password: 'x', totp: '111111' });
    expect(result.error?.message).toBe('Слишком много попыток — повторите через 14 мин');
  });
});

describe('check', () => {
  it('200 /auth/me — вошёл', async () => {
    const { auth, requests } = setup(() => json(200, { admin }));
    await expect(auth.check()).resolves.toEqual({ authenticated: true });
    expect(requests[0]?.path).toBe(adminMeRoute.path);
  });

  it('401 — не вошёл: выход и форма входа', async () => {
    const { auth } = setup(() => apiError(401, 'unauthorized'));
    await expect(auth.check()).resolves.toEqual({
      authenticated: false,
      logout: true,
      redirectTo: LOGIN_PATH,
    });
  });

  it('сервер недоступен — не вошёл, с причиной', async () => {
    const { auth } = setup(() => apiError(500, 'internal'));
    const result = await auth.check();
    expect(result.authenticated).toBe(false);
    expect(result.redirectTo).toBe(LOGIN_PATH);
    expect(result.error).toBeInstanceOf(AdminApiError);
  });

  it('параллельные check/getPermissions делят один запрос; кэш живёт 5 с', async () => {
    const { auth, requests, advance } = setup(() => json(200, { admin }));
    const [check, role, identity] = await Promise.all([
      auth.check(),
      auth.getPermissions?.(),
      auth.getIdentity?.(),
    ]);
    expect(check.authenticated).toBe(true);
    expect(role).toBe('moderator');
    expect(identity).toMatchObject({ id: ids.a });
    expect(requests).toHaveLength(1);
    advance(6_000);
    await auth.check();
    expect(requests).toHaveLength(2);
  });

  it('ошибка не остаётся в кэше', async () => {
    let fail = true;
    const { auth, requests } = setup(() =>
      fail ? apiError(500, 'internal') : json(200, { admin }),
    );
    await auth.check();
    fail = false;
    await expect(auth.check()).resolves.toEqual({ authenticated: true });
    expect(requests).toHaveLength(2);
  });
});

describe('onError', () => {
  it('401 от любого запроса — выход на форму входа', async () => {
    const { auth } = setup(() => json(200, { admin }));
    const error = new AdminApiError({ statusCode: 401, code: 'unauthorized' });
    await expect(auth.onError(error)).resolves.toEqual({
      logout: true,
      redirectTo: LOGIN_PATH,
      error,
    });
  });

  it('401 сбрасывает кэш /auth/me', async () => {
    const { auth, requests } = setup(() => json(200, { admin }));
    await auth.check();
    await auth.onError(new AdminApiError({ statusCode: 401, code: 'unauthorized' }));
    await auth.check();
    expect(requests).toHaveLength(2);
  });

  it('403 и прочее — без выхода', async () => {
    const { auth } = setup(() => json(200, { admin }));
    await expect(
      auth.onError(new AdminApiError({ statusCode: 403, code: 'forbidden' })),
    ).resolves.toEqual({});
    await expect(auth.onError(new Error('boom'))).resolves.toEqual({});
  });
});

describe('logout', () => {
  it('POST /auth/logout и форма входа; истёкшая сессия (401) — тоже успех', async () => {
    const { auth, requests } = setup(() => apiError(401, 'unauthorized'));
    await expect(auth.logout({})).resolves.toEqual({ success: true, redirectTo: LOGIN_PATH });
    expect(requests[0]?.method).toBe(adminLogoutRoute.method);
    expect(requests[0]?.path).toBe(adminLogoutRoute.path);
  });

  it('сбой сервера при выходе — уходим на форму входа, но с ошибкой', async () => {
    const { auth } = setup(() => apiError(500, 'internal'));
    const result = await auth.logout({});
    expect(result.success).toBe(true);
    expect(result.redirectTo).toBe(LOGIN_PATH);
    expect(result.error).toBeInstanceOf(AdminApiError);
  });

  it('после выхода роль спрашивается заново', async () => {
    let loggedIn = true;
    const { auth } = setup((request) => {
      if (request.path.endsWith('/auth/logout')) {
        loggedIn = false;
        return json(200, { ok: true });
      }
      return loggedIn ? json(200, { admin }) : apiError(401, 'unauthorized');
    });
    await expect(auth.getRole()).resolves.toBe('moderator');
    await auth.logout({});
    await expect(auth.getRole()).resolves.toBeUndefined();
    await expect(auth.getIdentity?.()).resolves.toBeNull();
  });
});
