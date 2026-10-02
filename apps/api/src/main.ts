import { createDb, rankSimilar } from '@tema/db';
import { RANKING_VERSION } from '@tema/domain';
import { BASKET_QUEUE, basketEnabled, createBasketStore } from '@tema/marketplaces/basket-service';
import { createSearchStore, RESOLVE_QUEUE, searchConfig } from '@tema/marketplaces/service';
import { createImgproxySigner } from '@tema/storage';
import { createTelegramAuth } from '@tema/telegram';
import { createYooKassaClient, yookassaProvider } from '@tema/yookassa';
import { PgBoss } from 'pg-boss';
import { createAdminDeps } from './admin/deps.ts';
import { type App, buildApp } from './app.ts';
import { pgBossAvatarJobs } from './avatars.ts';
import type { BillingDeps } from './billing/deps.ts';
import { payLinkKey } from './billing/pay-link.ts';
import { createApiTelegram } from './billing/telegram.ts';
import { type ApiConfig, loadConfig } from './config.ts';
import { pgBossJobs } from './jobs.ts';
import { cachedBotUsername } from './landing/bot-username.ts';
import { createLogger } from './logger.ts';
import { closeValkey, createValkey } from './valkey.ts';

let config: ApiConfig;
try {
  config = loadConfig();
} catch (err) {
  // Логгера ещё нет: его уровень берётся из того же окружения.
  process.stderr.write(`${(err as Error).message}\n`);
  process.exit(1);
}

const logger = createLogger({ level: config.logLevel });

const db = createDb({
  connectionString: config.databaseUrl,
  applicationName: 'tema-api',
  onPoolError: (err) => logger.error({ err }, 'postgres: ошибка простаивающего соединения'),
});
const valkey = createValkey(config.valkeyUrl, { logger });
// Кэш каталога — ускорение: при недоступности отвечаем из БД, поэтому таймаут короче.
const cacheValkey =
  config.catalogCacheValkeyUrl === null
    ? null
    : createValkey(config.catalogCacheValkeyUrl, {
        logger,
        connectionName: 'tema-api-cache',
        commandTimeoutMs: 250,
      });
const imgproxy = createImgproxySigner(config.imgproxy);
const platformAuth = createTelegramAuth({
  botToken: config.botToken,
  maxAgeSeconds: config.initDataMaxAgeSeconds,
});

// pg-boss только как продюсер: CatalogWriter ставит images.process в своей транзакции, bootstrap —
// avatars.fetch (§10). Очереди и расписания создаёт worker, поэтому supervise и schedule здесь
// выключены.
const boss = new PgBoss({
  connectionString: config.databaseUrl,
  schema: 'pgboss',
  application_name: 'tema-api',
  supervise: false,
  schedule: false,
});
boss.on('error', (err) => logger.error({ err }, 'pg-boss: ошибка'));

async function closeDeps(): Promise<void> {
  await Promise.allSettled([
    boss.stop({ graceful: true }),
    closeValkey(valkey),
    ...(cacheValkey === null ? [] : [closeValkey(cacheValkey)]),
    db.destroy(),
  ]);
}

// Bot API через ретранслятор (TG_API_ROOTS): счёт Stars (этап 5.4) и кнопка бота на лендинге (5.7).
const telegramApi =
  config.telegram === null ? null : createApiTelegram(config.botToken, config.telegram, logger);

// Оплата (§8.3, §8.4; этапы 5.2, 5.4): ЮKassa — если заданы ключи магазина, Stars — если задан
// корень Bot API (TG_API_ROOTS).
const billing: BillingDeps = {
  jobs: pgBossJobs(boss),
  yookassa:
    config.yookassa === null
      ? null
      : {
          provider: yookassaProvider({
            client: createYooKassaClient(config.yookassa),
            receipt: config.yookassa.receipt,
          }),
          returnUrl: config.yookassa.returnUrl,
        },
  stars: telegramApi === null ? null : { api: telegramApi },
  payLinkKey: payLinkKey(config.botToken),
};

let app: App;
try {
  await boss.start();
  const admin = createAdminDeps({ db, boss, logger });
  const marketplaceConfig = searchConfig();
  const marketplace = marketplaceConfig.enabled
    ? createSearchStore({
        rankingVersion: RANKING_VERSION,
        redis: valkey,
        config: marketplaceConfig,
        enqueue: (job) => boss.send(RESOLVE_QUEUE, job),
        catalogVersion: async () =>
          (await db.selectFrom('app_settings').select('catalog_version').executeTakeFirstOrThrow())
            .catalog_version,
        rank: (product) =>
          rankSimilar(
            db,
            `${product.title} ${product.category_hint ?? ''} ${Object.values(product.attributes).join(' ')}`,
          ),
        observe: (event) =>
          logger.info(
            { ...event, parser_version: '1', ranking_version: RANKING_VERSION },
            'marketplace.search',
          ),
      })
    : undefined;
  const basket =
    basketEnabled() &&
    marketplaceConfig.enabled &&
    marketplaceConfig.sources.includes('wildberries')
      ? createBasketStore({
          redis: valkey,
          enabled: true,
          config: marketplaceConfig,
          enqueue: (job) => boss.send(BASKET_QUEUE, job),
          rankingVersion: RANKING_VERSION,
          catalogVersion: async () =>
            (
              await db
                .selectFrom('app_settings')
                .select('catalog_version')
                .executeTakeFirstOrThrow()
            ).catalog_version,
          rank: (product) =>
            rankSimilar(
              db,
              `${product.title} ${product.category_hint ?? ''} ${Object.values(product.attributes).join(' ')}`,
            ),
        })
      : undefined;
  app = await buildApp({
    admin,
    ...(basket ? { basket } : {}),
    ...(marketplace ? { marketplace } : {}),
    db,
    valkey,
    ...(cacheValkey === null ? {} : { cacheValkey }),
    platformAuth,
    logger,
    imgproxy,
    avatars: pgBossAvatarJobs(boss),
    billing,
    ...(telegramApi === null
      ? {}
      : {
          landing: {
            botUsername: cachedBotUsername(telegramApi, (err) =>
              logger.warn({ err }, 'лендинг: getMe не ответил — кнопка бота позже'),
            ),
          },
        }),
    sessionTtlSeconds: config.sessionTtlSeconds,
    bootstrapRateLimitPerMin: config.bootstrapRateLimitPerMin,
    trustProxy: config.trustProxy,
  });
  await app.listen({ host: config.host, port: config.port });
} catch (err) {
  logger.fatal({ err }, 'api: не удалось запуститься');
  await closeDeps();
  process.exit(1);
}

let stopping = false;

// Деплой перезапускает процессы API по одному (§13.3): Fastify дожидается запросов в работе,
// новым отвечает 503, Caddy тем временем шлёт их во второй процесс.
async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (stopping) {
    logger.warn({ signal }, 'api: повторный сигнал, выход без ожидания');
    process.exit(1);
  }
  stopping = true;
  logger.info({ signal }, 'api: остановка');
  try {
    await app.close();
    await closeDeps();
    logger.info('api: остановлен');
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'api: ошибка при остановке');
    process.exit(1);
  }
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
