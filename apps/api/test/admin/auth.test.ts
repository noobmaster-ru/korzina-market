import { ADMIN_SESSION_COOKIE, adminRoutes as adminContracts } from '@tema/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminSessionKey } from '../../src/admin/session.ts';
import { totpCode } from '../../src/admin/totp.ts';
import { registeredRoutes } from '../../src/app.ts';
import {
  ADMIN_PASSWORD,
  type AdminTestContext,
  auditOf,
  createAdminTestContext,
  json,
  sessionCookieOf,
  type TestAdmin,
} from './helpers.ts';

// Вход в админку (PLAN §11, §15): email + пароль argon2 + TOTP (±1 шаг, без повтора кода),
// защита от перебора, сессия в httpOnly-cookie, роли, CSRF, IP allowlist, журнал входов.

let t: AdminTestContext;
let admin: TestAdmin;
let moderator: TestAdmin;

beforeAll(async () => {
  t = await createAdminTestContext();
  admin = await t.createAdmin('admin');
  moderator = await t.createAdmin('moderator');
});

afterAll(async () => {
  await t?.close();
});

const LOGIN = '/api/admin/v1/auth/login';
const ME = '/api/admin/v1/auth/me';
const LOGOUT = '/api/admin/v1/auth/logout';

function loginBody(who: TestAdmin, overrides: Record<string, string> = {}) {
  return {
    email: who.email,
    password: ADMIN_PASSWORD,
    totp: totpCode(who.totpSecret, t.clock.now),
    ...overrides,
  };
}

/** Неверный код: верный, сдвинутый на 1 по модулю 10⁶ (не совпадает ни с одним шагом окна). */
function wrongCode(who: TestAdmin): string {
  const code = Number(totpCode(who.totpSecret, t.clock.now));
  return String((code + 500_000) % 1_000_000).padStart(6, '0');
}

describe('вход', () => {
  it('успех: cookie HttpOnly/Secure/SameSite=Strict/Path=/api/admin, me, журнал с IP', async () => {
    t.clock.advance();
    const response = await t.request('POST', LOGIN, { body: loginBody(admin) });
    expect(response.statusCode).toBe(200);
    expect(json(response)).toEqual({
      admin: { id: admin.id, email: admin.email, role: 'admin' },
    });
    const setCookie = String(response.headers['set-cookie']);
    expect(setCookie).toMatch(new RegExp(`^${ADMIN_SESSION_COOKIE}=[A-Za-z0-9_-]{43};`));
    for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/api/admin']) {
      expect(setCookie).toContain(attribute);
    }
    // Токен — только в cookie, не в теле.
    const token = sessionCookieOf(response).split('=')[1] ?? '';
    expect(response.body).not.toContain(token);
    expect(response.headers['cache-control']).toBe('no-store');

    const me = await t.request('GET', ME, { cookie: sessionCookieOf(response) });
    expect(me.statusCode).toBe(200);
    expect(json(me)).toEqual({ admin: { id: admin.id, email: admin.email, role: 'admin' } });

    // В Valkey — sha256 токена, а не сам токен.
    expect(await t.valkey.client.exists(adminSessionKey(token))).toBe(1);
    expect(await t.valkey.client.exists(`admin:session:${token}`)).toBe(0);

    const entries = await auditOf(t.db, { entity: 'admin_auth', entityId: admin.id });
    expect(entries.at(-1)).toMatchObject({ action: 'login', actor_id: admin.id, ip: '127.0.0.1' });
    const row = await t.db
      .selectFrom('admin_users')
      .select(['last_login_at', 'totp_last_step'])
      .where('id', '=', admin.id)
      .executeTakeFirstOrThrow();
    expect(row.last_login_at?.getTime()).toBe(t.clock.now.getTime());
    expect(row.totp_last_step).toBe(Math.floor(t.clock.now.getTime() / 30_000));
  });

  it('email без учёта регистра и пробелов', async () => {
    t.clock.advance();
    const response = await t.request('POST', LOGIN, {
      body: loginBody(moderator, { email: `  ${moderator.email.toUpperCase()} ` }),
    });
    expect(response.statusCode).toBe(200);
  });

  it('TOTP соседнего шага принимается (окно ±1), старше — нет', async () => {
    const who = await t.createAdmin('moderator');
    t.clock.advance(120);
    const previous = totpCode(who.totpSecret, new Date(t.clock.now.getTime() - 30_000));
    expect(
      (await t.request('POST', LOGIN, { body: loginBody(who, { totp: previous }) })).statusCode,
    ).toBe(200);
    t.clock.advance(120);
    const stale = totpCode(who.totpSecret, new Date(t.clock.now.getTime() - 60_000));
    const response = await t.request('POST', LOGIN, { body: loginBody(who, { totp: stale }) });
    expect(response.statusCode).toBe(401);
  });

  it('один код дважды не принимается (RFC 6238 §5.2)', async () => {
    const who = await t.createAdmin('moderator');
    t.clock.advance();
    const body = loginBody(who);
    expect((await t.request('POST', LOGIN, { body })).statusCode).toBe(200);
    const replay = await t.request('POST', LOGIN, { body });
    expect(replay.statusCode).toBe(401);
    const entries = await auditOf(t.db, { entity: 'admin_auth', entityId: who.id });
    expect(entries.at(-1)).toMatchObject({ action: 'login_failed', diff: { reason: 'totp' } });
  });

  it('неверный пароль, неверный TOTP, чужой email — одинаковый 401 без подсказки', async () => {
    const who = await t.createAdmin('moderator');
    t.clock.advance();
    const cases = [
      { body: loginBody(who, { password: 'wrong password 123' }), reason: 'password' },
      { body: loginBody(who, { totp: wrongCode(who) }), reason: 'totp' },
      { body: loginBody(who, { email: 'nobody@example.ru' }), reason: 'unknown_email' },
    ];
    const bodies = new Set<string>();
    for (const { body } of cases) {
      const response = await t.request('POST', LOGIN, { body });
      expect(response.statusCode).toBe(401);
      expect(response.headers['set-cookie']).toBeUndefined();
      bodies.add(response.body);
    }
    expect(bodies.size).toBe(1);
    expect(JSON.parse([...bodies][0] ?? '{}')).toEqual({
      error: { code: 'invalid_credentials', message: expect.any(String) },
    });
    const reasons = (await auditOf(t.db, { entity: 'admin_auth', entityId: who.id })).map(
      (entry) => (entry.diff as { reason?: string } | null)?.reason,
    );
    expect(reasons).toEqual(['password', 'totp']);
    const unknown = await auditOf(t.db, { entity: 'admin_auth', entityId: null });
    expect(unknown.at(-1)).toMatchObject({
      action: 'login_failed',
      diff: { reason: 'unknown_email' },
    });
  });

  it('выключенный админ не входит', async () => {
    const who = await t.createAdmin('moderator');
    await t.db
      .updateTable('admin_users')
      .set({ is_active: false })
      .where('id', '=', who.id)
      .execute();
    t.clock.advance();
    expect((await t.request('POST', LOGIN, { body: loginBody(who) })).statusCode).toBe(401);
  });

  it('блокировка пары (email, IP) после N неудач: 429 с Retry-After даже с верными данными', async () => {
    const who = await t.createAdmin('moderator');
    t.clock.advance();
    for (let i = 0; i < t.config.login.maxAttemptsPerEmail; i++) {
      const response = await t.request('POST', LOGIN, {
        body: loginBody(who, { password: `wrong password ${i}` }),
      });
      expect(response.statusCode).toBe(401);
    }
    const blocked = await t.request('POST', LOGIN, { body: loginBody(who) });
    expect(blocked.statusCode).toBe(429);
    expect(json(blocked)).toMatchObject({ error: { code: 'rate_limited' } });
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(Number(blocked.headers['retry-after'])).toBeLessThanOrEqual(
      t.config.login.windowSeconds,
    );
    // Счётчик — по паре: другой админ с того же адреса входит…
    await expect(t.login(moderator)).resolves.toMatch(/^tema_admin=/);
    // …и этот же админ со своего адреса тоже: знающий только email не отключит его извне.
    await expect(t.login(who, { remoteAddress: '203.0.113.5' })).resolves.toMatch(/^tema_admin=/);
  });

  it('успешный вход обнуляет счётчик пары (email, IP)', async () => {
    const who = await t.createAdmin('moderator');
    for (let round = 0; round < 3; round++) {
      t.clock.advance();
      for (let i = 0; i < t.config.login.maxAttemptsPerEmail - 1; i++) {
        await t.request('POST', LOGIN, {
          body: loginBody(who, { password: `wrong ${i} xxxxxxx` }),
        });
      }
      await t.login(who);
    }
  });

  it('тело с неверной схемой — 400 с полями', async () => {
    const response = await t.request('POST', LOGIN, {
      body: { email: 'not-an-email', password: '', totp: '12' },
    });
    expect(response.statusCode).toBe(400);
    expect(json(response)).toMatchObject({
      error: {
        code: 'bad_request',
        fields: { email: expect.any(String), totp: expect.any(String) },
      },
    });
  });
});

describe('защита от перебора по IP', () => {
  let limited: AdminTestContext;
  beforeAll(async () => {
    limited = await createAdminTestContext({
      env: { ADMIN_LOGIN_MAX_ATTEMPTS_IP: '4', ADMIN_LOGIN_MAX_ATTEMPTS_EMAIL: '100' },
    });
  });
  afterAll(async () => {
    await limited?.close();
  });

  it('перебор разных email с одного адреса упирается в лимит IP', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      const response = await limited.request('POST', LOGIN, {
        body: { email: `guess${i}@example.ru`, password: 'guess password', totp: '000000' },
      });
      statuses.push(response.statusCode);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 429]);
    // С другого адреса — свой счётчик.
    const other = await limited.request('POST', LOGIN, {
      body: { email: 'guess@example.ru', password: 'guess password', totp: '000000' },
      remoteAddress: '198.51.100.20',
    });
    expect(other.statusCode).toBe(401);
  });
});

describe('перебор одного email с разных адресов', () => {
  let spread: AdminTestContext;
  beforeAll(async () => {
    spread = await createAdminTestContext({
      env: { ADMIN_LOGIN_MAX_ATTEMPTS_EMAIL: '2', ADMIN_LOGIN_ALERT_FAILURES_EMAIL: '4' },
    });
  });
  afterAll(async () => {
    await spread?.close();
  });

  it('вход не блокируется; на пороге неудач — одна запись журнала и предупреждение в лог', async () => {
    const who = await spread.createAdmin('admin');
    spread.clock.advance();
    for (let i = 0; i < 6; i++) {
      const response = await spread.request('POST', LOGIN, {
        body: { email: who.email, password: `wrong password ${i}`, totp: '000000' },
        remoteAddress: `198.51.100.${i + 1}`,
      });
      expect(response.statusCode, `попытка ${i + 1}`).toBe(401);
    }
    const alerts = (await auditOf(spread.db, { entity: 'admin_auth', entityId: who.id })).filter(
      (entry) => entry.action === 'login_failures_threshold',
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ actor_id: null, diff: { failures: 4 } });
    expect(spread.logs.text()).toContain('много неудачных входов на один email');
    expect(spread.logs.text()).not.toContain(who.email);
    // Настоящий админ со своего адреса входит.
    await expect(spread.login(who, { remoteAddress: '203.0.113.5' })).resolves.toMatch(
      /^tema_admin=/,
    );
  });
});

describe('сессия', () => {
  it('без cookie и с чужой cookie — 401; битая cookie стирается', async () => {
    expect((await t.request('GET', ME)).statusCode).toBe(401);
    const forged = await t.request('GET', ME, {
      cookie: `${ADMIN_SESSION_COOKIE}=${'A'.repeat(43)}`,
    });
    expect(forged.statusCode).toBe(401);
    expect(String(forged.headers['set-cookie'])).toContain('Max-Age=0');
    expect(forged.headers['cache-control']).toBe('no-store');
  });

  it('выход удаляет сессию и cookie, пишет журнал', async () => {
    const cookie = await t.login(moderator);
    const response = await t.request('POST', LOGOUT, { cookie });
    expect(response.statusCode).toBe(200);
    expect(String(response.headers['set-cookie'])).toContain('Max-Age=0');
    expect((await t.request('GET', ME, { cookie })).statusCode).toBe(401);
    const entries = await auditOf(t.db, { entity: 'admin_auth', entityId: moderator.id });
    expect(entries.at(-1)).toMatchObject({ action: 'logout', actor_id: moderator.id });
  });

  it('выключенный админ теряет доступ сразу, роль меняется без перелогина', async () => {
    const who = await t.createAdmin('moderator');
    const cookie = await t.login(who);
    expect((await t.request('GET', '/api/admin/v1/settings', { cookie })).statusCode).toBe(403);
    await t.db.updateTable('admin_users').set({ role: 'admin' }).where('id', '=', who.id).execute();
    expect((await t.request('GET', '/api/admin/v1/settings', { cookie })).statusCode).toBe(200);
    await t.db
      .updateTable('admin_users')
      .set({ is_active: false })
      .where('id', '=', who.id)
      .execute();
    expect((await t.request('GET', ME, { cookie })).statusCode).toBe(401);
  });

  it('абсолютный срок сессии: после ADMIN_SESSION_MAX_AGE_S — вход заново', async () => {
    const who = await t.createAdmin('moderator');
    const cookie = await t.login(who);
    expect((await t.request('GET', ME, { cookie })).statusCode).toBe(200);
    t.clock.advance(t.config.sessionMaxAgeSeconds + 1);
    expect((await t.request('GET', ME, { cookie })).statusCode).toBe(401);
  });
});

describe('роли', () => {
  const ADMIN_ONLY = [
    '/api/admin/v1/settings',
    '/api/admin/v1/plans',
    '/api/admin/v1/users',
    '/api/admin/v1/audit',
  ];
  const CATALOG = [
    '/api/admin/v1/categories',
    '/api/admin/v1/tiles',
    '/api/admin/v1/faq',
    '/api/admin/v1/suppliers',
    '/api/admin/v1/products',
  ];

  it('moderator: каталог и FAQ — да; настройки, тариф, пользователи, журнал — 403', async () => {
    const cookie = await t.login(moderator);
    for (const url of CATALOG) {
      expect((await t.request('GET', url, { cookie })).statusCode, url).toBe(200);
    }
    for (const url of ADMIN_ONLY) {
      const response = await t.request('GET', url, { cookie });
      expect(response.statusCode, url).toBe(403);
      expect(json(response)).toMatchObject({ error: { code: 'forbidden' } });
    }
    // Значение, отличное от текущего: разрешённый PATCH что-то поменял бы.
    const starsOf = async () =>
      (await t.db.selectFrom('app_settings').select('stars_enabled').executeTakeFirstOrThrow())
        .stars_enabled;
    const starsBefore = await starsOf();
    const patch = await t.request('PATCH', '/api/admin/v1/settings', {
      cookie,
      body: { stars_enabled: !starsBefore },
    });
    expect(patch.statusCode).toBe(403);
    expect(await starsOf()).toBe(starsBefore);
  });

  it('admin: всё', async () => {
    const cookie = await t.login(admin);
    for (const url of [...CATALOG, ...ADMIN_ONLY]) {
      expect((await t.request('GET', url, { cookie })).statusCode, url).toBe(200);
    }
  });

  it('все контракты admin API зарегистрированы', () => {
    for (const [name, contract] of Object.entries(adminContracts)) {
      expect(t.app.hasRoute({ method: contract.method, url: contract.path }), name).toBe(true);
    }
  });

  it('и наоборот: каждый маршрут /api/admin/* — из реестра adminRoutes', () => {
    // Маршрут мимо реестра не попал бы в проверки ролей, CSRF и IP allowlist этого файла.
    const known = new Set(
      Object.values(adminContracts).map((contract) => `${contract.method} ${contract.path}`),
    );
    const admin = registeredRoutes(t.app).filter(
      (route) => route.url.startsWith('/api/admin/') && route.method !== 'HEAD',
    );
    expect(admin.length).toBeGreaterThan(0);
    expect(
      admin.map((route) => `${route.method} ${route.url}`).filter((r) => !known.has(r)),
    ).toEqual([]);
  });
});

describe('CSRF', () => {
  it('небезопасный запрос с чужим Origin или без Origin — 403 до проверки сессии', async () => {
    const cookie = await t.login(admin);
    const foreign = await t.request('POST', LOGOUT, {
      cookie,
      headers: { origin: 'https://evil.example' },
    });
    expect(foreign.statusCode).toBe(403);
    expect(json(foreign)).toMatchObject({ error: { code: 'forbidden' } });

    const starsBefore = (
      await t.db.selectFrom('app_settings').select('stars_enabled').executeTakeFirstOrThrow()
    ).stars_enabled;
    const noOrigin = await t.app.inject({
      method: 'PATCH',
      url: '/api/admin/v1/settings',
      headers: { host: 'admin.example.test', cookie },
      payload: { stars_enabled: !starsBefore },
    });
    expect(noOrigin.statusCode).toBe(403);

    // Вход тоже защищён: форма входа с чужого сайта не пройдёт (login CSRF).
    const login = await t.request('POST', LOGIN, {
      body: loginBody(admin),
      headers: { origin: 'https://evil.example' },
    });
    expect(login.statusCode).toBe(403);

    // Сессия жива: отказ CSRF не разлогинивает.
    expect((await t.request('GET', ME, { cookie })).statusCode).toBe(200);
    const settings = await t.db
      .selectFrom('app_settings')
      .select('stars_enabled')
      .executeTakeFirstOrThrow();
    expect(settings.stars_enabled).toBe(starsBefore);
  });

  it('без Origin, но Sec-Fetch-Site: same-origin — пропускается; GET без Origin — тоже', async () => {
    const cookie = await t.login(admin);
    const sameOrigin = await t.app.inject({
      method: 'PATCH',
      url: '/api/admin/v1/settings',
      headers: { host: 'admin.example.test', cookie, 'sec-fetch-site': 'same-origin' },
      payload: { faq_delay_s: 660 },
    });
    expect(sameOrigin.statusCode).toBe(200);
    const get = await t.app.inject({
      method: 'GET',
      url: ME,
      headers: { host: 'admin.example.test', cookie },
    });
    expect(get.statusCode).toBe(200);
  });
});

describe('IP allowlist (§11, опционально)', () => {
  let restricted: AdminTestContext;
  beforeAll(async () => {
    restricted = await createAdminTestContext({
      env: { ADMIN_IP_ALLOWLIST: '10.0.0.0/8 192.0.2.7' },
    });
  });
  afterAll(async () => {
    await restricted?.close();
  });

  it('адрес вне списка — 403 даже на входе; из списка — работает', async () => {
    const who = await restricted.createAdmin('admin');
    restricted.clock.advance();
    const body = {
      email: who.email,
      password: ADMIN_PASSWORD,
      totp: totpCode(who.totpSecret, restricted.clock.now),
    };
    const outside = await restricted.request('POST', LOGIN, { body });
    expect(outside.statusCode).toBe(403);
    const inside = await restricted.request('POST', LOGIN, { body, remoteAddress: '10.20.30.40' });
    expect(inside.statusCode).toBe(200);
    const cookie = sessionCookieOf(inside);
    expect(
      (await restricted.request('GET', ME, { cookie, remoteAddress: '192.0.2.7' })).statusCode,
    ).toBe(200);
    expect(
      (await restricted.request('GET', ME, { cookie, remoteAddress: '192.0.2.8' })).statusCode,
    ).toBe(403);
  });
});

describe('логи', () => {
  it('без паролей, кодов TOTP, cookie и токенов сессии', async () => {
    const who = await t.createAdmin('moderator');
    const cookie = await t.login(who);
    await t.request('GET', ME, { cookie });
    t.clock.advance();
    const code = totpCode(who.totpSecret, t.clock.now);
    await t.request('POST', LOGIN, { body: loginBody(who, { password: 'wrong secret password' }) });
    // Явная попытка залогировать секреты полями объекта — redaction вырезает.
    t.logs.logger.info(
      {
        password: ADMIN_PASSWORD,
        totp: code,
        cookie,
        body: { password: ADMIN_PASSWORD, totp: code },
      },
      'проверка redaction',
    );
    const text = t.logs.text();
    const token = cookie.split('=')[1] ?? '';
    expect(text).not.toContain(ADMIN_PASSWORD);
    expect(text).not.toContain('wrong secret password');
    expect(text).not.toContain(token);
    expect(text).not.toContain(who.totpSecret);
    expect(text).not.toMatch(new RegExp(`"totp":"${code}"`));
    expect(text).toContain('проверка redaction');
  });
});
