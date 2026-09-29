import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { BOT_TOKEN, RELAY_SECRET } from './helpers.ts';

// Пароли выдуманные: проверяем, что они не попадают в текст ошибки.
const DATABASE_URL = 'postgres://tema:db-password-for-tests@localhost:5432/tema';
const VALKEY_URL = 'redis://:valkey-password-for-tests@localhost:6379/0';

const base = {
  BOT_TOKEN,
  TG_API_ROOTS: 'https://tg-relay.example.ru, https://tg-relay-kz.example.kz/',
  TG_RELAY_SECRET: RELAY_SECRET,
  DATABASE_URL,
  VALKEY_URL,
};

function errorOf(env: NodeJS.ProcessEnv): string {
  try {
    loadConfig(env);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('loadConfig не бросил ошибку');
}

describe('loadConfig', () => {
  it('разбирает корректное окружение', () => {
    const config = loadConfig({
      ...base,
      NODE_ENV: 'production',
      LOG_LEVEL: 'warn',
      TG_CHANNEL_ID: '-1003772043383',
      HEALTH_FILE: '/tmp/tema-health',
    });
    expect(config).toEqual({
      nodeEnv: 'production',
      logLevel: 'warn',
      botToken: BOT_TOKEN,
      apiRoots: ['https://tg-relay.example.ru', 'https://tg-relay-kz.example.kz'],
      relaySecret: RELAY_SECRET,
      databaseUrl: DATABASE_URL,
      valkeyUrl: VALKEY_URL,
      channelId: -1_003_772_043_383,
      healthFile: '/tmp/tema-health',
    });
  });

  it('значения по умолчанию; пустые строки из .env — это «не задано»', () => {
    const config = loadConfig({
      BOT_TOKEN,
      TG_API_ROOTS: 'https://api.telegram.org',
      TG_RELAY_SECRET: '',
      DATABASE_URL,
      VALKEY_URL,
      LOG_LEVEL: '',
      TG_CHANNEL_ID: '',
      HEALTH_FILE: '',
    });
    expect(config).toMatchObject({
      nodeEnv: 'development',
      logLevel: 'info',
      relaySecret: undefined,
      channelId: undefined,
      healthFile: undefined,
    });
  });

  it('без BOT_TOKEN, TG_API_ROOTS, DATABASE_URL и VALKEY_URL — понятная ошибка с именами переменных', () => {
    const message = errorOf({ BOT_TOKEN: '', DATABASE_URL: '' });
    expect(message).toContain('Некорректное окружение apps/bot');
    for (const name of ['BOT_TOKEN', 'TG_API_ROOTS', 'DATABASE_URL', 'VALKEY_URL']) {
      expect(message).toContain(name);
    }
  });

  it('значения секретов не попадают в текст ошибки', () => {
    const badToken = 'not-a-token-but-still-secret';
    const shortSecret = 'short-secret';
    const message = errorOf({ ...base, BOT_TOKEN: badToken, TG_RELAY_SECRET: shortSecret });
    expect(message).toContain('BOT_TOKEN');
    expect(message).toContain('TG_RELAY_SECRET');
    expect(message).not.toContain(badToken);
    expect(message).not.toContain(shortSecret);
  });

  it('токен, вписанный в TG_API_ROOTS, отклоняется без утечки', () => {
    const message = errorOf({
      ...base,
      TG_API_ROOTS: `https://tg-relay.example.ru/bot${BOT_TOKEN}`,
    });
    expect(message).toContain('TG_API_ROOTS');
    expect(message).not.toContain(BOT_TOKEN);
  });

  it('http:// разрешён только для loopback и только вне прода', () => {
    expect(loadConfig({ ...base, TG_API_ROOTS: 'http://127.0.0.1:8081' }).apiRoots).toEqual([
      'http://127.0.0.1:8081',
    ]);
    expect(errorOf({ ...base, TG_API_ROOTS: 'http://tg-relay.example.ru' })).toContain('https://');
    expect(
      errorOf({ ...base, NODE_ENV: 'production', TG_API_ROOTS: 'http://127.0.0.1:8081' }),
    ).toContain('https://');
  });

  it('в проде ретранслятор без TG_RELAY_SECRET — ошибка; прямой api.telegram.org — нет', () => {
    expect(errorOf({ ...base, NODE_ENV: 'production', TG_RELAY_SECRET: '' })).toContain(
      'TG_RELAY_SECRET',
    );
    const direct = loadConfig({
      BOT_TOKEN,
      NODE_ENV: 'production',
      TG_API_ROOTS: 'https://api.telegram.org',
      DATABASE_URL,
      VALKEY_URL,
    });
    expect(direct.relaySecret).toBeUndefined();
  });

  it('DATABASE_URL — postgres://, VALKEY_URL — redis://; пароли не попадают в текст ошибки', () => {
    expect(loadConfig({ ...base, DATABASE_URL: 'postgresql://localhost/tema' }).databaseUrl).toBe(
      'postgresql://localhost/tema',
    );
    expect(loadConfig({ ...base, VALKEY_URL: 'rediss://valkey.internal:6380' }).valkeyUrl).toBe(
      'rediss://valkey.internal:6380',
    );
    const message = errorOf({
      ...base,
      DATABASE_URL: 'mysql://tema:db-password-for-tests@localhost/tema',
      VALKEY_URL: 'http://:valkey-password-for-tests@localhost:6379',
    });
    expect(message).toContain('DATABASE_URL');
    expect(message).toContain('VALKEY_URL');
    expect(message).not.toContain('db-password-for-tests');
    expect(message).not.toContain('valkey-password-for-tests');
  });

  it('TG_CHANNEL_ID — отрицательный id канала', () => {
    for (const bad of ['1003772043383', '@tema_marketplace', '-0', '-12345678901234567']) {
      expect(errorOf({ ...base, TG_CHANNEL_ID: bad })).toContain('TG_CHANNEL_ID');
    }
  });
});
