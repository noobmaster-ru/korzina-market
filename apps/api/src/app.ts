import type { RouteContract, RouteSchema } from '@tema/contracts';
import type { Database } from '@tema/db';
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
import { createAccessHook } from './access.ts';
import type { AdminDeps } from './admin/context.ts';
import { adminRoutes } from './admin/routes.ts';
import { createSessionHook, routeFromContract } from './auth.ts';
import { catalogRoutes } from './catalog/routes.ts';
import { installErrorHandlers } from './errors.ts';
import type { Logger } from './logger.ts';
import { bootstrapRoutes } from './routes/bootstrap.ts';
import { healthRoutes } from './routes/health.ts';
import { createSessionStore, type SessionStore } from './sessions.ts';
import type { Valkey } from './valkey.ts';

export type App = FastifyInstance<
  RawServerDefault,
  RawRequestDefaultExpression,
  RawReplyDefaultExpression,
  Logger,
  ZodTypeProvider
>;

export interface AppDeps {
  readonly db: Database;
  readonly valkey: Valkey;
  /** Проверка launch-данных платформы (Telegram — initData, §6.1). */
  readonly platformAuth: PlatformAuth;
  readonly logger: Logger;
  /** Подпись URL картинок imgproxy (§5.4): `createImgproxySigner` из @tema/storage. */
  readonly imgproxy: ImgproxySigner;
  readonly sessionTtlSeconds: number;
  /** Адреса Caddy, которым доверяем X-Forwarded-For (§6.2, §13.1). Пусто — никому. */
  readonly trustProxy?: readonly string[];
  /** Верхняя граница проверки одной зависимости в /api/health, мс. */
  readonly healthTimeoutMs?: number;
  readonly now?: () => Date;
  /** Admin API (§11): собирает `createAdminDeps` в main.ts. Нет — маршруты админки не регистрируются. */
  readonly admin?: AdminDeps;
}

/** Всё, что нужно модулю маршрутов. `route` собирает опции Fastify из контракта. */
export interface RouteContext {
  readonly db: Database;
  readonly valkey: Valkey;
  readonly platformAuth: PlatformAuth;
  readonly sessions: SessionStore;
  readonly imgproxy: ImgproxySigner;
  readonly admin: AdminDeps | null;
  readonly healthTimeoutMs: number;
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
const ROUTES: readonly RouteModule[] = [healthRoutes, bootstrapRoutes, catalogRoutes, adminRoutes];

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
    db: deps.db,
    valkey: deps.valkey,
    platformAuth: deps.platformAuth,
    sessions,
    imgproxy: deps.imgproxy,
    admin: deps.admin ?? null,
    healthTimeoutMs: deps.healthTimeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS,
    now,
    route: (contract) => routeFromContract(contract, hooks),
  };

  for (const register of [...ROUTES, ...(options.extraRoutes ?? [])]) {
    register(app, ctx);
  }
  await app.ready();
  return app;
}
