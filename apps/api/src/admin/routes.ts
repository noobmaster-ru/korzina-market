import type { App, RouteContext, RouteModule } from '../app.ts';
import { adminAuthRoutes } from './auth.ts';
import { adminBillingRoutes } from './billing.ts';
import { adminBotRoutes } from './bot.ts';
import { adminCatalogRoutes } from './catalog.ts';
import type { AdminContext, AdminDeps, AdminRouteModule } from './context.ts';
import { createAdminGuard } from './guard.ts';
import { adminProductRoutes } from './products.ts';
import { createAdminSessionStore } from './session.ts';
import { adminSettingsRoutes } from './settings.ts';
import { adminSupplierRoutes } from './suppliers.ts';
import { adminUploadRoutes } from './uploads.ts';
import { adminUserRoutes } from './users.ts';

/**
 * Admin API этапа 1.6 (PLAN §11): `adminRoutes` из @tema/contracts, пути `/api/admin/v1/*`.
 *
 * `ctx.route` маршруты с `auth: 'admin'` не собирает (бросает ошибку): у админки своя сессия
 * и роли. Здесь свой хук (guard.ts): IP allowlist → CSRF → cookie `ADMIN_SESSION_COOKIE` →
 * сессия админа в Valkey → роль из `contract.adminRoles` (403 `forbidden`). Правки каталога —
 * только через CatalogWriter (§9), каждая пишется в `audit_log` (§11);
 * `app_settings.catalog_version` (§6.4) поднимает триггер БД при COMMIT — вручную не нужно.
 *
 * Зависимостей, которых нет в общем контексте (CatalogWriter поверх pg-boss, подпись S3,
 * окружение админки), модуль ждёт в `ctx.admin` — их собирает main.ts через
 * `createAdminDeps` (deps.ts). Без них admin API не регистрируется (тесты Mini App).
 */

/** Модули маршрутов админки. Все контракты `adminRoutes` из @tema/contracts — здесь. */
const MODULES: readonly AdminRouteModule[] = [
  adminAuthRoutes,
  adminCatalogRoutes,
  adminSupplierRoutes,
  adminProductRoutes,
  adminUploadRoutes,
  adminSettingsRoutes,
  adminUserRoutes,
  adminBillingRoutes,
  adminBotRoutes,
];

/** Регистрирует все маршруты админки на приложении. */
export function registerAdminRoutes(app: App, ctx: RouteContext, deps: AdminDeps): void {
  if (!app.hasRequestDecorator('admin')) app.decorateRequest('admin', null);
  const sessions = createAdminSessionStore({
    valkey: ctx.valkey,
    idleTtlSeconds: deps.config.sessionIdleTtlSeconds,
    maxAgeSeconds: deps.config.sessionMaxAgeSeconds,
    now: ctx.now,
  });
  const guard = createAdminGuard({
    db: ctx.db,
    sessions,
    origins: deps.config.origins,
    ipAllowlist: deps.config.ipAllowlist,
  });
  const adminCtx: AdminContext = {
    db: ctx.db,
    valkey: ctx.valkey,
    imgproxy: ctx.imgproxy,
    now: ctx.now,
    writer: deps.writer,
    jobs: deps.jobs,
    uploads: deps.uploads,
    config: deps.config,
    sessions,
    route: (contract) => guard.route(contract),
  };
  for (const register of MODULES) register(app, adminCtx);
}

/** Модуль маршрутов с явными зависимостями — для `extraRoutes` в тестах. */
export function createAdminRoutes(deps: AdminDeps): RouteModule {
  return (app, ctx) => registerAdminRoutes(app, ctx, deps);
}

/**
 * Точка регистрации в src/app.ts. Зависимости — `ctx.admin` (поле `AppDeps.admin`, его
 * добавляет подключение в app.ts/main.ts); пока его нет — admin API не регистрируется.
 */
export const adminRoutes = (
  app: App,
  ctx: RouteContext & { readonly admin?: AdminDeps | null },
): void => {
  if (ctx.admin == null) {
    app.log.info('admin API не подключён: нет зависимостей (AppDeps.admin)');
    return;
  }
  registerAdminRoutes(app, ctx, ctx.admin);
};
