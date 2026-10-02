import type { RouteContract, RouteSchema } from '@tema/contracts';
import type { Database } from '@tema/db';
import type { BasketStore } from '@tema/marketplaces/basket-service';
import type { SearchStore } from '@tema/marketplaces/service';
import type { PlatformAuth } from '@tema/platform';
import type { ImgproxySigner } from '@tema/storage';
import Fastify, {
  type FastifyInstance,
  type RawReplyDefaultExpression,
  type RawRequestDefaultExpression,
  type RawServerDefault,
} from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { z } from 'zod';
import { createAccessHook } from './access.ts';
import type { AdminDeps } from './admin/context.ts';
import { adminRoutes } from './admin/routes.ts';
import { createSessionHook, routeFromContract } from './auth.ts';
import type { AvatarJobs } from './avatars.ts';
import type { BillingDeps } from './billing/deps.ts';
import { billingRoutes } from './billing/routes.ts';
import { basketRoutes } from './catalog/basket.ts';
import { marketplaceRoutes } from './catalog/marketplace.ts';
import { catalogRoutes } from './catalog/routes.ts';
import { BOOTSTRAP_RATE_LIMIT_PER_MIN } from './config.ts';
import { installErrorHandlers } from './errors.ts';
import { type LandingDeps, landingRoutes } from './landing/routes.ts';
import type { Logger } from './logger.ts';
import { type AppMetrics, createMetrics, metricsRoutes } from './metrics.ts';
import { bootstrapRoutes } from './routes/bootstrap.ts';
import { healthRoutes } from './routes/health.ts';
import { rumRoutes } from './routes/rum.ts';
import { createSessionStore, type SessionStore } from './sessions.ts';
import type { Valkey } from './valkey.ts';

// Тексты ошибок zod — по-русски: admin API отдаёт их модератору в `fields` 400 (подсказки формы,
// §11; src/admin/errors.ts, CatalogWriter `parseInput`). Настройка глобальная для процесса API,
// экземпляр zod один с @tema/contracts. Ответы Mini App текстов zod не содержат (src/errors.ts:
// только код и общее сообщение), бандл Mini App, worker и bot эту строку не выполняют.
z.config(z.locales.ru());

export type App = FastifyInstance<
  RawServerDefault,
  RawRequestDefaultExpression,
  RawReplyDefaultExpression,
  Logger,
  ZodTypeProvider
>;

export interface AppDeps {
  readonly marketplace?: SearchStore;
  readonly basket?: BasketStore;
  readonly db: Database;
  /** Сессии, лимиты, счётчики входа — всё, что нельзя вытеснять ради кэша. */
  readonly valkey: Valkey;
  /**
   * Valkey для кэша ответов каталога (§6.4). Отдельный экземпляр с allkeys-lru: вытеснение
   * при нехватке памяти трогает только кэш, а не сессии и лимиты в `valkey` (отклонение от
   * одного Valkey §3/§13.1 — ревью безопасности этапа 1). Нет — кэш в `valkey`.
   */
  readonly cacheValkey?: Valkey;
  /** Проверка launch-данных платформы (Telegram — initData, §6.1). */
  readonly platformAuth: PlatformAuth;
  readonly logger: Logger;
  /** Подпись URL картинок imgproxy (§5.4): `createImgproxySigner` из @tema/storage. */
  readonly imgproxy: ImgproxySigner;
  readonly sessionTtlSeconds: number;
  /** Лимит bootstrap в минуту на личность платформы (§6.4); нет — `BOOTSTRAP_RATE_LIMIT_PER_MIN`. */
  readonly bootstrapRateLimitPerMin?: number;
  /** Адреса Caddy, которым доверяем X-Forwarded-For (§6.2, §13.1). Пусто — никому. */
  readonly trustProxy?: readonly string[];
  /** Верхняя граница проверки одной зависимости в /api/health, мс. */
  readonly healthTimeoutMs?: number;
  readonly now?: () => Date;
  /** Admin API (§11): собирает `createAdminDeps` в main.ts. Нет — маршруты админки не регистрируются. */
  readonly admin?: AdminDeps;
  /**
   * Постановка `avatars.fetch` (§5.4, §10): `pgBossAvatarJobs` в main.ts. Нет — bootstrap фото
   * не запрашивает (тесты без pg-boss).
   */
  readonly avatars?: AvatarJobs;
  /** Метрики Prometheus (src/metrics.ts); нет — свой реестр у приложения. */
  readonly metrics?: AppMetrics;
  /** Оплата (src/billing/deps.ts); нет — ссылка на оплату и вебхуки недоступны. */
  readonly billing?: BillingDeps;
  /** Лендинг (src/landing): @username бота для кнопки; нет — кнопки «Открыть в Telegram» нет. */
  readonly landing?: LandingDeps;
}

/** Всё, что нужно модулю маршрутов. `route` собирает опции Fastify из контракта. */
export interface RouteContext {
  readonly marketplace: SearchStore | null;
  readonly basket: BasketStore | null;
  readonly db: Database;
  readonly valkey: Valkey;
  /** Valkey кэша каталога (`AppDeps.cacheValkey`, по умолчанию — `valkey`). */
  readonly cacheValkey: Valkey;
  readonly platformAuth: PlatformAuth;
  readonly sessions: SessionStore;
  readonly imgproxy: ImgproxySigner;
  readonly admin: AdminDeps | null;
  /** `avatars.fetch` (src/avatars.ts); `null` — не ставится. */
  readonly avatars: AvatarJobs | null;
  /** Метрики Prometheus: RUM (§5.3) и то, что отдаёт `GET /metrics`. */
  readonly metrics: AppMetrics;
  /** Оплата (`AppDeps.billing`); `null` — не настроена. */
  readonly billing: BillingDeps | null;
  /** Лендинг (`AppDeps.landing`); `null` — без кнопки бота. */
  readonly landing: LandingDeps | null;
  readonly healthTimeoutMs: number;
  /** Лимит bootstrap в минуту на личность платформы (src/routes/bootstrap.ts). */
  readonly bootstrapRateLimitPerMin: number;
  /** Текущее время: тесты подменяют через `AppDeps.now`. */
  readonly now: () => Date;
  /**
   * Опции маршрута Mini App: Bearer-сессия и, для `requiresAccess`, проверка доступа с 402
   * (§6.2). Маршруты админки (`auth: 'admin'`) — не через него: см. src/admin/routes.ts.
   */
  readonly route: <S extends RouteSchema>(
    contract: RouteContract<S>,
  ) => ReturnType<typeof routeFromContract<S>>;
}

export type RouteModule = (app: App, ctx: RouteContext) => void;

export interface BuildAppOptions {
  /** Дополнительные маршруты — для тестов (маршрут за Bearer-хуком на этапе 0 есть только там). */
  readonly extraRoutes?: readonly RouteModule[];
}

/**
 * Точки регистрации маршрутов. Каталог Mini App (этап 1.4) и админка (этап 1.6) — отдельные
 * модули, чтобы их можно было наполнять независимо, не трогая этот файл.
 */
const ROUTES: readonly RouteModule[] = [
  healthRoutes,
  bootstrapRoutes,
  catalogRoutes,
  marketplaceRoutes,
  basketRoutes,
  rumRoutes,
  billingRoutes,
  landingRoutes,
  adminRoutes,
  metricsRoutes,
];

/** Маршрут, который зарегистрировало приложение. */
export interface RegisteredRoute {
  readonly method: string;
  readonly url: string;
}

const routeTables = new WeakMap<App, RegisteredRoute[]>();

/**
 * Все маршруты приложения в порядке регистрации, включая HEAD, который Fastify добавляет к
 * GET. Для контрактного теста paywall (§18 п. 8): каждый маршрут Mini App должен быть в
 * реестре `routes` @tema/contracts, иначе его не проверят без доступа.
 */
export function registeredRoutes(app: App): readonly RegisteredRoute[] {
  return routeTables.get(app) ?? [];
}

// Caddy проверяет /api/health с таймаутом 2 с (infra/caddy/Caddyfile.prod): укладываемся с запасом.
const DEFAULT_HEALTH_TIMEOUT_MS = 1_000;

/**
 * Приложение без сетевого сокета: `main.ts` вызывает `listen`, тесты — `inject`.
 * Зависимости (БД, Valkey) создаёт и закрывает вызывающий код.
 */
export async function buildApp(deps: AppDeps, options: BuildAppOptions = {}): Promise<App> {
  const trustProxy = deps.trustProxy ?? [];
  const app: App = Fastify({
    loggerInstance: deps.logger,
    trustProxy: trustProxy.length > 0 ? [...trustProxy] : false,
  }).withTypeProvider<ZodTypeProvider>();

  const routeTable: RegisteredRoute[] = [];
  routeTables.set(app, routeTable);
  app.addHook('onRoute', (route) => {
    for (const method of [route.method].flat()) routeTable.push({ method, url: route.url });
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorateRequest('user', null);
  app.decorateRequest('access', null);
  installErrorHandlers(app);

  const sessions = createSessionStore({
    valkey: deps.valkey,
    ttlSeconds: deps.sessionTtlSeconds,
    now: deps.now,
  });
  const now = deps.now ?? (() => new Date());
  const hooks = {
    session: createSessionHook(sessions),
    access: createAccessHook({ db: deps.db, now }),
  };
  const ctx: RouteContext = {
    marketplace: deps.marketplace ?? null,
    basket: deps.basket ?? null,
    db: deps.db,
    valkey: deps.valkey,
    cacheValkey: deps.cacheValkey ?? deps.valkey,
    platformAuth: deps.platformAuth,
    sessions,
    imgproxy: deps.imgproxy,
    admin: deps.admin ?? null,
    avatars: deps.avatars ?? null,
    billing: deps.billing ?? null,
    landing: deps.landing ?? null,
    metrics: deps.metrics ?? createMetrics(),
    healthTimeoutMs: deps.healthTimeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS,
    bootstrapRateLimitPerMin: deps.bootstrapRateLimitPerMin ?? BOOTSTRAP_RATE_LIMIT_PER_MIN,
    now,
    route: (contract) => routeFromContract(contract, hooks),
  };

  for (const register of [...ROUTES, ...(options.extraRoutes ?? [])]) {
    register(app, ctx);
  }
  await app.ready();
  return app;
}
