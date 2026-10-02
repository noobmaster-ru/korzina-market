import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';

const DATABASE_URL = 'postgres://tema:s3cret@localhost:5432/tema';

describe('loadConfig', () => {
  it('корзина выключена по умолчанию; включение требует WB/Valkey и корректного флага', () => {
    expect(loadConfig({ DATABASE_URL }).basketSearch).toBeUndefined();
    expect(() => loadConfig({ DATABASE_URL, BASKET_SEARCH_ENABLED: 'true' })).toThrow(
      'Wildberries',
    );
    expect(() => loadConfig({ DATABASE_URL, BASKET_SEARCH_ENABLED: 'maybe' })).toThrow(
      'BASKET_SEARCH_ENABLED',
    );
    const env = {
      DATABASE_URL,
      BASKET_SEARCH_ENABLED: 'true',
      MARKETPLACE_SEARCH_ENABLED: 'true',
      MARKETPLACE_SEARCH_SOURCES: 'wildberries',
    };
    expect(() => loadConfig(env)).toThrow('VALKEY_URL');
    expect(loadConfig({ ...env, VALKEY_URL: 'redis://localhost:6379/0' }).basketSearch).toBe(true);
    expect(() => loadConfig({ ...env, MARKETPLACE_SEARCH_SOURCES: 'ozon' })).toThrow('Wildberries');
  });
  it('поиск по ссылке может работать без отправки сообщений, но требует Valkey', () => {
    const env = {
      DATABASE_URL,
      MARKETPLACE_SEARCH_ENABLED: 'true',
      MARKETPLACE_SEARCH_SOURCES: 'wildberries',
    };
    expect(() => loadConfig(env)).toThrow('VALKEY_URL');
    const config = loadConfig({ ...env, VALKEY_URL: 'redis://localhost:6379/0' });
    expect(config.marketplace).toEqual({ enabled: true, sources: ['wildberries'] });
    expect(config.marketplaceValkeyUrl).toBe('redis://localhost:6379/0');
    expect(config.messaging).toBeUndefined();
  });
  it('читает DATABASE_URL, LOG_LEVEL и HEALTH_FILE', () => {
    expect(
      loadConfig({ DATABASE_URL, LOG_LEVEL: 'debug', HEALTH_FILE: '/tmp/tema-health' }),
    ).toEqual({
      databaseUrl: DATABASE_URL,
      logLevel: 'debug',
      healthFile: '/tmp/tema-health',
      images: undefined,
      imagesDisabledReason: 'не задан S3_BUCKET',
      messagingDisabledReason: 'не задан BOT_TOKEN, VALKEY_URL, MINIAPP_URL, APP_DOMAIN',
      channelDisabledReason: 'не задан TG_CHANNEL_ID, BOT_TOKEN',
    });
  });

  it('LOG_LEVEL по умолчанию — info, HEALTH_FILE не задан', () => {
    expect(loadConfig({ DATABASE_URL })).toEqual({
      databaseUrl: DATABASE_URL,
      logLevel: 'info',
      healthFile: undefined,
      images: undefined,
      imagesDisabledReason: 'не задан S3_BUCKET',
      messagingDisabledReason: 'не задан BOT_TOKEN, VALKEY_URL, MINIAPP_URL, APP_DOMAIN',
      channelDisabledReason: 'не задан TG_CHANNEL_ID, BOT_TOKEN',
    });
  });

  it('пустые LOG_LEVEL и HEALTH_FILE из .env — это «не задано», как в api и bot', () => {
    expect(loadConfig({ DATABASE_URL, LOG_LEVEL: '', HEALTH_FILE: '' })).toEqual({
      databaseUrl: DATABASE_URL,
      logLevel: 'info',
      healthFile: undefined,
      images: undefined,
      imagesDisabledReason: 'не задан S3_BUCKET',
      messagingDisabledReason: 'не задан BOT_TOKEN, VALKEY_URL, MINIAPP_URL, APP_DOMAIN',
      channelDisabledReason: 'не задан TG_CHANNEL_ID, BOT_TOKEN',
    });
  });

  it('принимает схему postgresql://', () => {
    const url = 'postgresql://tema@db/tema';
    expect(loadConfig({ DATABASE_URL: url }).databaseUrl).toBe(url);
  });

  it('падает без DATABASE_URL', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
  });

  it('отклоняет не-postgres URL', () => {
    expect(() => loadConfig({ DATABASE_URL: 'http://localhost:5432/tema' })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('отклоняет неизвестный LOG_LEVEL', () => {
    expect(() => loadConfig({ DATABASE_URL, LOG_LEVEL: 'verbose' })).toThrow(/LOG_LEVEL/);
  });

  it('не раскрывает пароль в тексте ошибки', () => {
    const bad = 'postgres://tema:s3cret@localhost:5432/tema';
    expect(() => loadConfig({ DATABASE_URL: bad, LOG_LEVEL: 'nope' })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('s3cret') }),
    );
  });

  describe('images.process: S3 и прогрев imgcache (§10)', () => {
    const S3 = {
      S3_BUCKET: 'tema-staging-images',
      S3_ENDPOINT: 'https://s3.twcstorage.ru',
      S3_REGION: 'ru-1',
      S3_ACCESS_KEY_ID: 'AKIDEXAMPLE',
      S3_SECRET_ACCESS_KEY: 's3-secret-VALUE',
    };
    const IMGPROXY = {
      IMGCACHE_URL: 'http://imgcache:80',
      IMGPROXY_KEY: 'aa11',
      IMGPROXY_SALT: 'bb22',
      IMG_SOURCE_PREFIX: 's3://tema-staging-images/',
    };

    it('S3 и imgcache заданы — обработка с прогревом', () => {
      expect(loadConfig({ DATABASE_URL, ...S3, ...IMGPROXY }).images).toEqual({
        s3: {
          endpoint: 'https://s3.twcstorage.ru',
          region: 'ru-1',
          bucket: 'tema-staging-images',
          accessKeyId: 'AKIDEXAMPLE',
          secretAccessKey: 's3-secret-VALUE',
          forcePathStyle: false,
        },
        warmup: {
          imgcacheUrl: 'http://imgcache:80',
          imgproxy: { key: 'aa11', salt: 'bb22', sourcePrefix: 's3://tema-staging-images/' },
        },
      });
    });

    it('без IMGCACHE_URL — обработка без прогрева; path-style по флагу', () => {
      const images = loadConfig({ DATABASE_URL, ...S3, S3_FORCE_PATH_STYLE: 'true' }).images;
      expect(images?.warmup).toBeUndefined();
      expect(images?.s3.forcePathStyle).toBe(true);
    });

    it('без S3_BUCKET — обработка выключена, даже если заданы ключи S3 (dev .env)', () => {
      const { S3_BUCKET: _, ...rest } = S3;
      expect(loadConfig({ DATABASE_URL, ...rest, ...IMGPROXY }).images).toBeUndefined();
    });

    it('S3_BUCKET без ключей — обработка выключена с причиной (секретов ещё нет в sops)', () => {
      const { S3_ACCESS_KEY_ID: _id, S3_SECRET_ACCESS_KEY: _secret, ...rest } = S3;
      const config = loadConfig({ DATABASE_URL, ...rest });
      expect(config.images).toBeUndefined();
      expect(config.imagesDisabledReason).toMatch(/S3_ACCESS_KEY_ID/);
    });

    it('ошибки: S3_BUCKET без endpoint и региона, ключ без пары, IMGCACHE_URL без подписи', () => {
      expect(() => loadConfig({ DATABASE_URL, S3_BUCKET: 'tema-staging-images' })).toThrow(
        /S3_ENDPOINT[\s\S]*S3_REGION/,
      );
      const { S3_SECRET_ACCESS_KEY: _, ...onlyId } = S3;
      expect(() => loadConfig({ DATABASE_URL, ...onlyId })).toThrow(/S3_SECRET_ACCESS_KEY/);
      expect(() => loadConfig({ DATABASE_URL, ...S3, IMGCACHE_URL: 'http://imgcache' })).toThrow(
        /IMGPROXY_KEY/,
      );
    });

    it('секрет S3 не попадает в текст ошибки', () => {
      expect(() => loadConfig({ DATABASE_URL, ...S3, S3_ENDPOINT: 'not-a-url' })).toThrow(
        expect.objectContaining({ message: expect.not.stringContaining('s3-secret-VALUE') }),
      );
    });
  });
});

describe('loadConfig: профиль бота (bot.profile_sync)', () => {
  const TELEGRAM = {
    BOT_TOKEN: '7012345678:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawQ',
    TG_API_ROOTS: 'https://api.telegram.org',
  };

  it('по умолчанию выключено: локальный worker с токеном staging-бота профиль не трогает', () => {
    const config = loadConfig({
      DATABASE_URL,
      ...TELEGRAM,
      MINIAPP_URL: 'https://app.localhost:8443/',
    });
    expect(config.telegram?.profileSync).toBeUndefined();
  });

  it('BOT_PROFILE_SYNC=true — URL кнопки меню из MINIAPP_URL', () => {
    const config = loadConfig({
      DATABASE_URL,
      ...TELEGRAM,
      BOT_PROFILE_SYNC: 'true',
      MINIAPP_URL: 'https://app.staging.example.ru/?v=42',
    });
    expect(config.telegram?.profileSync).toEqual({
      miniAppUrl: 'https://app.staging.example.ru/?v=42',
    });
  });

  it('BOT_PROFILE_SYNC=true без MINIAPP_URL или BOT_TOKEN — ошибка; MINIAPP_URL только https', () => {
    expect(() => loadConfig({ DATABASE_URL, ...TELEGRAM, BOT_PROFILE_SYNC: 'true' })).toThrow(
      /MINIAPP_URL/,
    );
    expect(() =>
      loadConfig({
        DATABASE_URL,
        BOT_PROFILE_SYNC: 'true',
        MINIAPP_URL: 'https://app.example.ru/',
      }),
    ).toThrow(/BOT_TOKEN/);
    expect(() =>
      loadConfig({ DATABASE_URL, ...TELEGRAM, MINIAPP_URL: 'http://app.example.ru/' }),
    ).toThrow(/https/);
  });
});

describe('loadConfig: сообщения бота (outbox.dispatch)', () => {
  const MESSAGING = {
    BOT_TOKEN: '7012345678:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawQ',
    TG_API_ROOTS: 'https://api.telegram.org',
    VALKEY_URL: 'redis://:pass@valkey:6379/0',
    MINIAPP_URL: 'https://app.seller-watcher.ru/?v=42',
    APP_DOMAIN: 'seller-watcher.ru',
  };

  it('всё задано — лимитер в Valkey, кнопки Mini App, домен документов', () => {
    expect(loadConfig({ DATABASE_URL, ...MESSAGING }).messaging).toEqual({
      valkeyUrl: 'redis://:pass@valkey:6379/0',
      miniAppUrl: 'https://app.seller-watcher.ru/?v=42',
      appDomain: 'seller-watcher.ru',
    });
  });

  it('чего-то нет — выключено с причиной, сообщения ждут в очереди', () => {
    const { VALKEY_URL: _valkey, APP_DOMAIN: _domain, ...rest } = MESSAGING;
    const config = loadConfig({ DATABASE_URL, ...rest });
    expect(config.messaging).toBeUndefined();
    expect(config.messagingDisabledReason).toBe('не задан VALKEY_URL, APP_DOMAIN');
    expect(() => loadConfig({ DATABASE_URL, ...MESSAGING, APP_DOMAIN: 'https://x.ru' })).toThrow(
      /APP_DOMAIN/,
    );
    // dev: `APP_DOMAIN=localhost` из .env.example.
    expect(
      loadConfig({ DATABASE_URL, ...MESSAGING, APP_DOMAIN: 'localhost' }).messaging?.appDomain,
    ).toBe('localhost');
  });
});

describe('loadConfig: закрытый канал (channel.*)', () => {
  const TELEGRAM = {
    BOT_TOKEN: '7012345678:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawQ',
    TG_API_ROOTS: 'https://api.telegram.org',
  };

  it('TG_CHANNEL_ID и BOT_TOKEN — канал включён', () => {
    const config = loadConfig({ DATABASE_URL, ...TELEGRAM, TG_CHANNEL_ID: '-1003772043383' });
    expect(config.channel).toEqual({ chatId: -1_003_772_043_383 });
    expect(config.channelDisabledReason).toBeUndefined();
  });

  it('чего-то нет — выключен с причиной, задачи ждут в очереди; id — только канала', () => {
    expect(loadConfig({ DATABASE_URL, TG_CHANNEL_ID: '-1003772043383' })).toMatchObject({
      channel: undefined,
      channelDisabledReason: 'не задан BOT_TOKEN',
    });
    expect(loadConfig({ DATABASE_URL, ...TELEGRAM, TG_CHANNEL_ID: '' })).toMatchObject({
      channel: undefined,
      channelDisabledReason: 'не задан TG_CHANNEL_ID',
    });
    for (const bad of ['1003772043383', '@tema_marketplace', '-12345678901234567']) {
      expect(() => loadConfig({ DATABASE_URL, ...TELEGRAM, TG_CHANNEL_ID: bad })).toThrow(
        /TG_CHANNEL_ID/,
      );
    }
  });
});
