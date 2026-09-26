import type { RouteContract, RouteSchema } from '@tema/contracts';
import type { Database } from '@tema/db';
import type { PlatformAuth } from '@tema/platform';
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
import { createSessionHook, routeFromContract } from './auth.ts';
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
  readonly sessionTtlSeconds: number;
  /** Адреса Caddy, которым доверяем X-Forwarded-For (§6.2, §13.1). Пусто — никому. */
  readonly trustProxy?: readonly string[];
  /** Верхняя граница проверки одной зависимости в /api/health, мс. */
  readonly healthTimeoutMs?: number;
  readonly now?: () => Date;
}

/** Всё, что нужно модулю маршрутов. `route` собирает опции Fastify из контракта. */
export interface RouteContext {
  readonly db: Database;
  readonly valkey: Valkey;
  readonly platformAuth: PlatformAuth;
  readonly sessions: SessionStore;
  readonly healthTimeoutMs: number;
  readonly route: <S extends RouteSchema>(
    contract: RouteContract<S>,
  ) => ReturnType<typeof routeFromContract<S>>;
}

export type RouteModule = (app: App, ctx: RouteContext) => void;

export interface BuildAppOptions {
  /** Дополнительные маршруты — для тестов (маршрут за Bearer-хуком на этапе 0 есть только там). */
  readonly extraRoutes?: readonly RouteModule[];
}

const ROUTES: readonly RouteModule[] = [healthRoutes, bootstrapRoutes];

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
  installErrorHandlers(app);

  const sessions = createSessionStore({
    valkey: deps.valkey,
    ttlSeconds: deps.sessionTtlSeconds,
    now: deps.now,
  });
  const sessionHook = createSessionHook(sessions);
  const ctx: RouteContext = {
    db: deps.db,
    valkey: deps.valkey,
    platformAuth: deps.platformAuth,
    sessions,
    healthTimeoutMs: deps.healthTimeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS,
    route: (contract) => routeFromContract(contract, sessionHook),
  };

  for (const register of [...ROUTES, ...(options.extraRoutes ?? [])]) {
    register(app, ctx);
  }
  await app.ready();
  return app;
}
