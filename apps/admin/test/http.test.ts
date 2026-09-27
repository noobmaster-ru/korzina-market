import { describe, expect, it } from 'vitest';
import { deleteErrorNotification } from '../src/api/delete-error.ts';
import {
  AdminApiError,
  buildUrl,
  createAdminHttp,
  errorText,
  NETWORK_ERROR_STATUS,
  parseRetryAfter,
} from '../src/api/http.ts';
import { apiError, fakeFetch, json } from './helpers.ts';

describe('buildUrl', () => {
  it('относительный путь — от /api/admin/v1, пустые параметры пропускаются', () => {
    expect(buildUrl('products', { _start: 0, _end: 10, q: '', status: undefined, x: null })).toBe(
      '/api/admin/v1/products?_start=0&_end=10',
    );
    expect(buildUrl('/api/admin/v1/auth/me')).toBe('/api/admin/v1/auth/me');
    expect(buildUrl('suppliers', { is_active: false, q: 'чай & кофе' })).toBe(
      '/api/admin/v1/suppliers?is_active=false&q=%D1%87%D0%B0%D0%B9+%26+%D0%BA%D0%BE%D1%84%D0%B5',
    );
  });

  it('абсолютный путь вне /api/admin/ — ошибка (клиент только для админки)', () => {
    expect(() => buildUrl('/api/v1/bootstrap')).toThrow(/вне \/api\/admin/);
  });
});

describe('createAdminHttp', () => {
  it('JSON-тело, cookie того же origin, без кэша', async () => {
    const api = fakeFetch(() => json(200, { ok: true }));
    const http = createAdminHttp({ fetch: api.fetch });
    await expect(
      http.request('tiles/order', { method: 'PUT', body: { ids: ['a'] } }),
    ).resolves.toEqual({ ok: true });
    const [request] = api.requests;
    expect(request?.method).toBe('PUT');
    expect(request?.path).toBe('/api/admin/v1/tiles/order');
    expect(request?.body).toEqual({ ids: ['a'] });
    expect(request?.headers.get('Content-Type')).toBe('application/json');
    expect(request?.credentials).toBe('same-origin');
  });

  it('GET без тела и без Content-Type', async () => {
    const api = fakeFetch(() => json(200, { items: [], total: 0 }));
    await createAdminHttp({ fetch: api.fetch }).request('faq');
    expect(api.requests[0]?.headers.get('Content-Type')).toBeNull();
    expect(api.requests[0]?.body).toBeUndefined();
  });

  it('ошибка API → AdminApiError с кодом, полями и текстом для уведомления', async () => {
    const api = fakeFetch(() =>
      apiError(400, 'bad_request', { 'contacts.0.value': 'Неверная ссылка Telegram' }),
    );
    const error = await createAdminHttp({ fetch: api.fetch })
      .request('suppliers', { method: 'POST', body: {} })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AdminApiError);
    const apiErr = error as AdminApiError;
    expect(apiErr.statusCode).toBe(400);
    expect(apiErr.code).toBe('bad_request');
    expect(apiErr.errors).toEqual({ 'contacts.0.value': 'Неверная ссылка Telegram' });
    // `message` сервера пользователю не показываем — только текст по коду и тексты полей.
    expect(apiErr.message).toBe('Проверьте заполнение полей: Неверная ссылка Telegram');
    expect(apiErr.serverMessage).toBe('server: bad_request');
  });

  it('ответ не в формате API (502 от прокси) — ошибка с кодом HTTP', async () => {
    const api = fakeFetch(() => new Response('<html>Bad Gateway</html>', { status: 502 }));
    const error = (await createAdminHttp({ fetch: api.fetch })
      .request('faq')
      .catch((e: unknown) => e)) as AdminApiError;
    expect(error.statusCode).toBe(502);
    expect(error.code).toBeUndefined();
    expect(error.message).toBe('Ошибка сервера — повторите позже');
  });

  it('сеть недоступна → statusCode 0', async () => {
    const http = createAdminHttp({
      fetch: () => Promise.reject(new TypeError('Failed to fetch')),
    });
    const error = (await http.request('faq').catch((e: unknown) => e)) as AdminApiError;
    expect(error.statusCode).toBe(NETWORK_ERROR_STATUS);
    expect(error.message).toBe('Нет связи с сервером');
  });

  it('отмена запроса не превращается в сетевую ошибку', async () => {
    const http = createAdminHttp({
      fetch: () => Promise.reject(new DOMException('aborted', 'AbortError')),
    });
    await expect(http.request('faq')).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('429 — срок из Retry-After, а не «через минуту» (у входа окно 15 минут)', async () => {
    const api = fakeFetch(() => {
      const response = apiError(429, 'rate_limited');
      response.headers.set('Retry-After', '900');
      return response;
    });
    const error = (await createAdminHttp({ fetch: api.fetch })
      .request('auth/login', { method: 'POST', body: {} })
      .catch((e: unknown) => e)) as AdminApiError;
    expect(error.retryAfterSeconds).toBe(900);
    expect(error.message).toBe('Слишком много попыток — повторите через 15 мин');

    expect(errorText(429, 'rate_limited', undefined, 61)).toBe(
      'Слишком много попыток — повторите через 2 мин',
    );
    expect(errorText(429, 'rate_limited', undefined, 30)).toBe(
      'Слишком много попыток — повторите через 30 с',
    );
    expect(errorText(429, 'rate_limited')).toBe('Слишком много попыток — повторите позже');
    // 429 не в формате API (прокси) — тот же текст.
    expect(errorText(429, undefined)).toBe('Слишком много попыток — повторите позже');
  });

  it('Retry-After: только секунды; дата HTTP и мусор — нет срока', () => {
    expect(parseRetryAfter('120')).toBe(120);
    expect(parseRetryAfter(null)).toBeUndefined();
    expect(parseRetryAfter('Wed, 21 Oct 2026 07:28:00 GMT')).toBeUndefined();
    expect(parseRetryAfter('-5')).toBeUndefined();
  });

  it('204 — без тела', async () => {
    const api = fakeFetch(() => new Response(null, { status: 204 }));
    await expect(createAdminHttp({ fetch: api.fetch }).request('x/y')).resolves.toBeUndefined();
  });
});

describe('уведомление о неудачном удалении', () => {
  const notify = deleteErrorNotification('Категорию не удалось удалить', 'Сначала уберите плитки.');

  it('409 — причина и что делать; тексты полей сервера — к ней', () => {
    expect(notify(new AdminApiError({ statusCode: 409, code: 'conflict' }))).toEqual({
      type: 'error',
      message: 'Категорию не удалось удалить',
      description: 'Сначала уберите плитки.',
    });
    expect(
      notify(
        new AdminApiError({
          statusCode: 409,
          code: 'conflict',
          errors: { category: 'плиток: 1' },
        }),
      ).description,
    ).toBe('Сначала уберите плитки. (плиток: 1)');
  });

  it('другие ошибки — текст ошибки по коду', () => {
    expect(notify(new AdminApiError({ statusCode: 500, code: 'internal' })).description).toBe(
      'Ошибка сервера — повторите позже',
    );
  });
});
