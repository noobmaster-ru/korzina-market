import {
  bearerAuthorization,
  bootstrapResponseSchema,
  errorResponseSchema,
  tmaAuthorization,
} from '@tema/contracts';
import { Redis } from 'iovalkey';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sessionKey } from '../src/sessions.ts';
import { closeValkey } from '../src/valkey.ts';
import {
  BOT_TOKEN,
  createTestContext,
  initDataHash,
  OTHER_BOT_TOKEN,
  randomTelegramUser,
  signUser,
  TEST_VALKEY_URL,
  type TelegramUser,
  type TestContext,
} from './helpers.ts';

const SESSION_TTL_S = 600;

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestContext({ sessionTtlSeconds: SESSION_TTL_S, initDataMaxAgeSeconds: 3600 });
});

afterAll(async () => {
  await ctx?.close();
});

function bootstrap(authorization?: string) {
  return ctx.app.inject({
    method: 'GET',
    url: '/api/v1/bootstrap',
    headers: authorization === undefined ? {} : { authorization },
  });
}

async function identityOf(externalId: number) {
  return ctx.db
    .selectFrom('user_identities')
    .innerJoin('users', 'users.id', 'user_identities.user_id')
    .selectAll('user_identities')
    .select(['users.last_seen_at', 'users.trial_started_at', 'users.access_state'])
    .where('platform', '=', 'telegram')
    .where('external_id', '=', externalId)
    .execute();
}

function expectError(
  response: { statusCode: number; json(): unknown },
  status: number,
  code: string,
) {
  expect(response.statusCode).toBe(status);
  const body = errorResponseSchema.parse(response.json());
  expect(body.error.code).toBe(code);
}

describe('GET /api/v1/bootstrap', () => {
  it('валидная initData → 200 по контракту, пользователь и identity созданы, триала нет', async () => {
    const tgUser = randomTelegramUser();
    const started = Date.now();
    const response = await bootstrap(tmaAuthorization(signUser(tgUser)));

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const body = bootstrapResponseSchema.parse(response.json());
    expect(body.user.currency).toBe('RUB');
    expect(body.user.identity).toEqual({
      platform: 'telegram',
      username: tgUser.username,
      first_name: tgUser.first_name,
      last_name: tgUser.last_name,
      language_code: tgUser.language_code,
      // Фото ещё не загружено (avatars.fetch, §5.4).
      avatar: null,
    });
    expect(body.bot_started).toBe(false);
    expect(body.allows_write_to_pm).toBe(true);
    // Токен ≥ 256 бит: 32 байта в base64url.
    expect(Buffer.from(body.session.token, 'base64url')).toHaveLength(32);
    const expiresAt = Date.parse(body.session.expires_at);
    expect(expiresAt).toBeGreaterThanOrEqual(started + SESSION_TTL_S * 1000);
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + SESSION_TTL_S * 1000);

    const rows = await identityOf(tgUser.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      user_id: body.user.id,
      username: tgUser.username,
      allows_write_to_pm: true,
      bot_started_at: null,
      // §6.1 п. 4: триал стартует только с /start.
      trial_started_at: null,
      access_state: 'inactive',
    });
  });

  it('сессия лежит в Valkey по sha256 токена с TTL сессии, самого токена там нет', async () => {
    const response = await bootstrap(tmaAuthorization(signUser(randomTelegramUser())));
    const { session, user } = bootstrapResponseSchema.parse(response.json());
    const valkey = ctx.valkey.client;

    const stored = JSON.parse((await valkey.get(sessionKey(session.token))) ?? 'null');
    expect(stored).toMatchObject({ uid: user.id, p: 'telegram' });
    const ttl = await valkey.ttl(sessionKey(session.token));
    expect(ttl).toBeGreaterThan(SESSION_TTL_S - 5);
    expect(ttl).toBeLessThanOrEqual(SESSION_TTL_S);
    expect(await valkey.exists(`session:${session.token}`)).toBe(0);
  });

  it('повторный вход — тот же пользователь, профиль и last_seen_at обновлены', async () => {
    const tgUser = randomTelegramUser();
    const first = bootstrapResponseSchema.parse(
      (await bootstrap(tmaAuthorization(signUser(tgUser)))).json(),
    );
    const longAgo = new Date('2026-01-01T00:00:00Z');
    await ctx.db
      .updateTable('users')
      .set({ last_seen_at: longAgo })
      .where('id', '=', first.user.id)
      .execute();

    // Пользователь сменил username, убрал фамилию и запретил боту писать.
    const { last_name: _lastName, allows_write_to_pm: _allows, ...rest } = tgUser;
    const changed: TelegramUser = { ...rest, username: `renamed_${tgUser.id}` };
    const beforeSecond = Date.now();
    const response = await bootstrap(tmaAuthorization(signUser(changed)));
    expect(response.statusCode).toBe(200);
    const second = bootstrapResponseSchema.parse(response.json());

    expect(second.user.id).toBe(first.user.id);
    expect(second.session.token).not.toBe(first.session.token);
    expect(second.user.identity.username).toBe(`renamed_${tgUser.id}`);
    expect(second.user.identity.last_name).toBeNull();
    expect(second.allows_write_to_pm).toBe(false);

    const rows = await identityOf(tgUser.id);
    expect(rows).toHaveLength(1);
    const [after] = rows;
    expect(after?.username).toBe(`renamed_${tgUser.id}`);
    expect(after?.last_name).toBeNull();
    expect(after?.allows_write_to_pm).toBe(false);
    // Часы Postgres и Node на одной машине; секунда запаса на округление.
    expect(after?.last_seen_at.getTime()).toBeGreaterThan(beforeSecond - 1000);
  });

  it('параллельные первые входы одного человека создают одного пользователя', async () => {
    const tgUser = randomTelegramUser();
    const initData = signUser(tgUser);
    const responses = await Promise.all(
      Array.from({ length: 12 }, () => bootstrap(tmaAuthorization(initData))),
    );

    expect(responses.map((response) => response.statusCode)).toEqual(Array(12).fill(200));
    const ids = new Set(
      responses.map((response) => bootstrapResponseSchema.parse(response.json()).user.id),
    );
    expect(ids.size).toBe(1);
    expect(await identityOf(tgUser.id)).toHaveLength(1);

    // Откаченные попытки не оставили пользователей без identity.
    const orphans = await ctx.db
      .selectFrom('users')
      .leftJoin('user_identities', 'user_identities.user_id', 'users.id')
      .select('users.id')
      .where('user_identities.id', 'is', null)
      .execute();
    expect(orphans).toEqual([]);
  });

  it('просроченная initData → 401 init_data_expired', async () => {
    const tgUser = randomTelegramUser();
    const authDate = new Date(Date.now() - 2 * 3600 * 1000);
    const response = await bootstrap(tmaAuthorization(signUser(tgUser, { authDate })));
    expectError(response, 401, 'init_data_expired');
    expect(await identityOf(tgUser.id)).toEqual([]);
  });

  it('подпись чужим токеном → 401 init_data_invalid', async () => {
    const tgUser = randomTelegramUser();
    const response = await bootstrap(
      tmaAuthorization(signUser(tgUser, { token: OTHER_BOT_TOKEN })),
    );
    expectError(response, 401, 'init_data_invalid');
    expect(await identityOf(tgUser.id)).toEqual([]);
  });

  it('данные изменены после подписи → 401 init_data_invalid', async () => {
    const tgUser = randomTelegramUser();
    const params = new URLSearchParams(signUser(tgUser));
    params.set('user', JSON.stringify({ ...tgUser, id: tgUser.id + 1 }));
    const response = await bootstrap(tmaAuthorization(params.toString()));
    expectError(response, 401, 'init_data_invalid');
  });

  it('без заголовка, с Bearer или мусором вместо initData → 401', async () => {
    expectError(await bootstrap(), 401, 'unauthorized');
    expectError(await bootstrap(bearerAuthorization('a'.repeat(43))), 401, 'unauthorized');
    expectError(await bootstrap('tma'), 401, 'unauthorized');
    expectError(await bootstrap(tmaAuthorization('garbage')), 401, 'init_data_invalid');
  });
});

describe('rate limit bootstrap (§6.4)', () => {
  let limited: TestContext;
  let raw: Redis;
  beforeAll(async () => {
    // Часы API — середина минуты: окно лимита не сменится посреди теста.
    const now = new Date(Math.floor(Date.now() / 60_000) * 60_000 + 30_000);
    limited = await createTestContext({ deps: { bootstrapRateLimitPerMin: 3, now: () => now } });
    raw = new Redis(TEST_VALKEY_URL, { connectionName: 'tema-api-test-bootstrap-limit' });
  });
  afterAll(async () => {
    if (raw !== undefined) await closeValkey(raw);
    await limited?.close();
  });

  async function sessionCount(): Promise<number> {
    let count = 0;
    let cursor = '0';
    do {
      const [next, keys] = await raw.scan(
        cursor,
        'MATCH',
        `${limited.valkey.prefix}session:*`,
        'COUNT',
        1000,
      );
      count += keys.length;
      cursor = next;
    } while (cursor !== '0');
    return count;
  }

  async function lastSeen(externalId: number) {
    const row = await limited.db
      .selectFrom('user_identities')
      .innerJoin('users', 'users.id', 'user_identities.user_id')
      .select(['users.last_seen_at', 'user_identities.username'])
      .where('platform', '=', 'telegram')
      .where('external_id', '=', externalId)
      .executeTakeFirstOrThrow();
    return row;
  }

  it('сверх лимита на пользователя — 429 с Retry-After до upsert и сессии; у другого свой счёт', async () => {
    const tgUser = randomTelegramUser();
    const send = (user: TelegramUser) =>
      limited.app.inject({
        method: 'GET',
        url: '/api/v1/bootstrap',
        headers: { authorization: tmaAuthorization(signUser(user)) },
      });
    for (let i = 0; i < 3; i++) expect((await send(tgUser)).statusCode).toBe(200);
    const sessions = await sessionCount();
    const before = await lastSeen(tgUser.id);

    // Тот же человек с новым username: upsert его бы записал, но до него дело не доходит.
    const blocked = await send({ ...tgUser, username: `renamed_${tgUser.id}` });
    expectError(blocked, 429, 'rate_limited');
    const retryAfter = Number(blocked.headers['retry-after']);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);
    expect(await sessionCount()).toBe(sessions);
    expect(await lastSeen(tgUser.id)).toEqual(before);

    expect((await send(randomTelegramUser())).statusCode).toBe(200);
  });

  it('неверная initData лимит не расходует: он считается после проверки подписи', async () => {
    const tgUser = randomTelegramUser();
    const forged = signUser(tgUser, { token: OTHER_BOT_TOKEN });
    for (let i = 0; i < 5; i++) {
      expectError(
        await limited.app.inject({
          method: 'GET',
          url: '/api/v1/bootstrap',
          headers: { authorization: tmaAuthorization(forged) },
        }),
        401,
        'init_data_invalid',
      );
    }
    const valid = await limited.app.inject({
      method: 'GET',
      url: '/api/v1/bootstrap',
      headers: { authorization: tmaAuthorization(signUser(tgUser)) },
    });
    expect(valid.statusCode).toBe(200);
  });
});

describe('логи bootstrap', () => {
  it('не содержат initData, hash, токен бота и токен сессии', async () => {
    const tgUser = randomTelegramUser();
    const valid = signUser(tgUser);
    const expired = signUser(tgUser, { authDate: new Date(Date.now() - 2 * 3600 * 1000) });
    const forged = signUser(tgUser, { token: OTHER_BOT_TOKEN });
    const from = ctx.logs.lines.length;

    const ok = await bootstrap(tmaAuthorization(valid));
    const { session } = bootstrapResponseSchema.parse(ok.json());
    await bootstrap(tmaAuthorization(expired));
    await bootstrap(tmaAuthorization(forged));
    await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/__test/whoami',
      headers: { authorization: bearerAuthorization(session.token) },
    });

    const logs = ctx.logs.lines.slice(from).join('');
    // Логи действительно пишутся: запросы и причина отказа видны.
    expect(logs).toContain('/api/v1/bootstrap');
    expect(logs).toContain('signature_invalid');

    const secrets = [
      valid,
      expired,
      forged,
      initDataHash(valid),
      initDataHash(expired),
      initDataHash(forged),
      // ПД пользователя в логи запросов тоже не пишем.
      tgUser.username ?? '',
      BOT_TOKEN,
      BOT_TOKEN.split(':')[1] ?? BOT_TOKEN,
      session.token,
      sessionKey(session.token),
    ];
    for (const secret of secrets) {
      expect(logs).not.toContain(secret);
    }
  });
});
