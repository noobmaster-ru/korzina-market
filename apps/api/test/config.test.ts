import { describe, expect, it } from 'vitest';
import { loadConfig, loadMigrateConfig } from '../src/config.ts';
import { BOT_TOKEN } from './helpers.ts';

const DB_PASSWORD = 'db-secret-password';

const IMGPROXY_KEY = 'ab'.repeat(32);
const IMGPROXY_SALT = 'cd'.repeat(32);

const BASE_ENV = {
  DATABASE_URL: `postgres://tema:${DB_PASSWORD}@localhost:5432/tema`,
  VALKEY_URL: 'redis://localhost:6379/0',
  BOT_TOKEN,
  IMGPROXY_KEY,
  IMGPROXY_SALT,
  IMG_SOURCE_PREFIX: 's3://tema-staging-images/',
};

describe('loadConfig', () => {
  it('минимальное окружение → значения по умолчанию из плана', () => {
    expect(loadConfig(BASE_ENV)).toEqual({
      logLevel: 'info',
      host: '127.0.0.1',
      port: 3000,
      databaseUrl: BASE_ENV.DATABASE_URL,
      valkeyUrl: BASE_ENV.VALKEY_URL,
      // Без отдельного Valkey кэш каталога живёт в VALKEY_URL.
      catalogCacheValkeyUrl: null,
      botToken: BOT_TOKEN,
      // §6.1: порог initData и TTL сессии — 24 ч.
      initDataMaxAgeSeconds: 86_400,
      sessionTtlSeconds: 86_400,
      // §6.4 [уточнить]: bootstrap — 20 в минуту на пользователя.
      bootstrapRateLimitPerMin: 20,
      trustProxy: [],
      imgproxy: {
        key: IMGPROXY_KEY,
        salt: IMGPROXY_SALT,
        sourcePrefix: 's3://tema-staging-images/',
      },
      // ЮKassa не задана — оплата картой выключена (этап 5.2).
      yookassa: null,
      // Корня Bot API нет — счёт Stars в Mini App недоступен (этап 5.4).
      telegram: null,
    });
  });

  it('Bot API для счёта Stars: корни и секрет ретранслятора; http — только loopback вне прода', () => {
    const relaySecret = 'r'.repeat(32);
    expect(
      loadConfig({
        ...BASE_ENV,
        TG_API_ROOTS: 'https://relay-1.example.org, https://relay-2.example.org',
        TG_RELAY_SECRET: relaySecret,
      }).telegram,
    ).toEqual({
      apiRoots: ['https://relay-1.example.org', 'https://relay-2.example.org'],
      relaySecret,
    });
    expect(
      loadConfig({ ...BASE_ENV, TG_API_ROOTS: 'http://127.0.0.1:8081' }).telegram?.apiRoots,
    ).toEqual(['http://127.0.0.1:8081']);
    expect(() =>
      loadConfig({ ...BASE_ENV, NODE_ENV: 'production', TG_API_ROOTS: 'http://127.0.0.1:8081' }),
    ).toThrow(/apps\/api/);
    const short = () =>
      loadConfig({ ...BASE_ENV, TG_API_ROOTS: 'https://a.example.org', TG_RELAY_SECRET: 'short' });
    expect(short).toThrow(/TG_RELAY_SECRET/);
    expect(short).not.toThrow(/short/);
  });

  it('ЮKassa: магазин с ключом и адресом возврата; без ключа — ошибка без значений', () => {
    expect(
      loadConfig({
        ...BASE_ENV,
        YOOKASSA_SHOP_ID: '123456',
        YOOKASSA_SECRET_KEY: 'test_secret-value',
        YOOKASSA_RETURN_URL: 'https://t.me/tema_bot',
      }).yookassa,
    ).toMatchObject({ shopId: '123456', returnUrl: 'https://t.me/tema_bot' });
    expect(() => loadConfig({ ...BASE_ENV, YOOKASSA_SHOP_ID: '123456' })).toThrow(
      /YOOKASSA_SECRET_KEY/,
    );
  });

  it('imgproxy: ключ и соль — hex, источник — префикс URL со слешем в конце (§5.4)', () => {
    expect(loadConfig({ ...BASE_ENV, IMG_SOURCE_PREFIX: 'local:///' }).imgproxy.sourcePrefix).toBe(
      'local:///',
    );
    expect(() => loadConfig({ ...BASE_ENV, IMGPROXY_KEY: 'not-hex' })).toThrow(/IMGPROXY_KEY/);
    expect(() => loadConfig({ ...BASE_ENV, IMGPROXY_SALT: '' })).toThrow(/IMGPROXY_SALT/);
    expect(() => loadConfig({ ...BASE_ENV, IMG_SOURCE_PREFIX: 's3://bucket' })).toThrow(
      /IMG_SOURCE_PREFIX/,
    );
    // Значение ключа в текст ошибки не попадает.
    expect(() => loadConfig({ ...BASE_ENV, IMGPROXY_KEY: 'zz-secret-zz' })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('zz-secret-zz') }),
    );
  });

  it('пустые строки из .env считаются незаданными', () => {
    const config = loadConfig({
      ...BASE_ENV,
      LOG_LEVEL: '',
      API_PORT: '',
      INIT_DATA_MAX_AGE_S: '',
      SESSION_TTL_S: '',
      TRUST_PROXY: '',
    });
    expect(config).toMatchObject({
      logLevel: 'info',
      port: 3000,
      initDataMaxAgeSeconds: 86_400,
      trustProxy: [],
    });
  });

  it('отдельный Valkey кэша каталога и лимит bootstrap', () => {
    const config = loadConfig({
      ...BASE_ENV,
      CATALOG_CACHE_VALKEY_URL: 'redis://:secret@valkey-cache:6379/0',
      BOOTSTRAP_RATE_LIMIT_PER_MIN: '5',
    });
    expect(config).toMatchObject({
      catalogCacheValkeyUrl: 'redis://:secret@valkey-cache:6379/0',
      bootstrapRateLimitPerMin: 5,
    });
    expect(loadConfig({ ...BASE_ENV, CATALOG_CACHE_VALKEY_URL: '' }).catalogCacheValkeyUrl).toBe(
      null,
    );
    expect(() => loadConfig({ ...BASE_ENV, CATALOG_CACHE_VALKEY_URL: 'http://x' })).toThrow(
      /CATALOG_CACHE_VALKEY_URL/,
    );
    expect(() => loadConfig({ ...BASE_ENV, BOOTSTRAP_RATE_LIMIT_PER_MIN: '0' })).toThrow(
      /BOOTSTRAP_RATE_LIMIT_PER_MIN/,
    );
  });

  it('читает числа и список адресов прокси', () => {
    const config = loadConfig({
      ...BASE_ENV,
      API_HOST: '0.0.0.0',
      API_PORT: '8080',
      INIT_DATA_MAX_AGE_S: '3600',
      SESSION_TTL_S: '600',
      TRUST_PROXY: '172.30.0.10, 10.0.0.0/24,::1',
      LOG_LEVEL: 'debug',
    });
    expect(config).toMatchObject({
      host: '0.0.0.0',
      port: 8080,
      initDataMaxAgeSeconds: 3600,
      sessionTtlSeconds: 600,
      trustProxy: ['172.30.0.10', '10.0.0.0/24', '::1'],
      logLevel: 'debug',
    });
  });

  it.each(['true', '*', 'loopback', '0.0.0.0/0', '10.0.0.1/33', 'caddy'])(
    'TRUST_PROXY=%s — ошибка: доверяем только конкретным адресам Caddy',
    (value) => {
      expect(() => loadConfig({ ...BASE_ENV, TRUST_PROXY: value })).toThrow(/TRUST_PROXY/);
    },
  );

  it('без обязательных переменных — ошибка с именами, но без значений секретов', () => {
    let message = '';
    try {
      loadConfig({ DATABASE_URL: BASE_ENV.DATABASE_URL, BOT_TOKEN: 'not-a-token', API_PORT: '0' });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('VALKEY_URL');
    expect(message).toContain('BOT_TOKEN');
    expect(message).toContain('API_PORT');
    expect(message).not.toContain('not-a-token');
    expect(message).not.toContain(DB_PASSWORD);
  });

  it('отклоняет неположительные TTL и порог initData', () => {
    expect(() => loadConfig({ ...BASE_ENV, SESSION_TTL_S: '0' })).toThrow(/SESSION_TTL_S/);
    expect(() => loadConfig({ ...BASE_ENV, INIT_DATA_MAX_AGE_S: '-1' })).toThrow(
      /INIT_DATA_MAX_AGE_S/,
    );
  });
});

describe('loadMigrateConfig', () => {
  it('миграциям достаточно DATABASE_URL', () => {
    expect(loadMigrateConfig({ DATABASE_URL: BASE_ENV.DATABASE_URL })).toEqual({
      logLevel: 'info',
      databaseUrl: BASE_ENV.DATABASE_URL,
    });
  });

  it('без DATABASE_URL — ошибка', () => {
    expect(() => loadMigrateConfig({})).toThrow(/DATABASE_URL/);
  });
});
