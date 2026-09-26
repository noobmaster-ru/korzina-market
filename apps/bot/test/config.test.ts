import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { BOT_TOKEN, RELAY_SECRET } from './helpers.ts';

const base = {
  BOT_TOKEN,
  TG_API_ROOTS: 'https://tg-relay.example.ru, https://tg-relay-kz.example.kz/',
  TG_RELAY_SECRET: RELAY_SECRET,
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
      MINIAPP_URL: 'https://app.example.ru/?v=1',
      HEALTH_FILE: '/tmp/tema-health',
    });
    expect(config).toEqual({
      nodeEnv: 'production',
      logLevel: 'warn',
      botToken: BOT_TOKEN,
      apiRoots: ['https://tg-relay.example.ru', 'https://tg-relay-kz.example.kz'],
      relaySecret: RELAY_SECRET,
      miniAppUrl: 'https://app.example.ru/?v=1',
      healthFile: '/tmp/tema-health',
    });
  });

  it('значения по умолчанию; пустые строки из .env — это «не задано»', () => {
    const config = loadConfig({
      BOT_TOKEN,
      TG_API_ROOTS: 'https://api.telegram.org',
      TG_RELAY_SECRET: '',
      MINIAPP_URL: '',
      LOG_LEVEL: '',
      HEALTH_FILE: '',
    });
    expect(config).toMatchObject({
      nodeEnv: 'development',
      logLevel: 'info',
      relaySecret: undefined,
      miniAppUrl: undefined,
      healthFile: undefined,
    });
  });

  it('без BOT_TOKEN и TG_API_ROOTS — понятная ошибка с именами переменных', () => {
    const message = errorOf({ BOT_TOKEN: '' });
    expect(message).toContain('Некорректное окружение apps/bot');
    expect(message).toContain('BOT_TOKEN');
    expect(message).toContain('TG_API_ROOTS');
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
    });
    expect(direct.relaySecret).toBeUndefined();
  });

  it('MINIAPP_URL — только https', () => {
    expect(errorOf({ ...base, MINIAPP_URL: 'http://app.example.ru/' })).toContain('MINIAPP_URL');
  });
});
