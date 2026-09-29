import {
  type AdminPlan,
  type AdminSettings,
  adminPlanGetRoute,
  adminPlanListRoute,
  adminPlanUpdateRoute,
  adminSettingsGetRoute,
  adminSettingsUpdateRoute,
} from '@tema/contracts';
import type { DB, Plan, Settings } from '@tema/db';
import type { Kysely } from 'kysely';
import { mapDbError } from '../catalog/writer-errors.ts';
import { changedFields, diffOf, writeAudit } from '../catalog/writer-support.ts';
import { ApiError } from '../errors.ts';
import type { AdminRouteModule } from './context.ts';
import { AdminApiError } from './errors.ts';
import { actorOf } from './guard.ts';
import { adminPageWindow, iso, orderClause } from './list.ts';

// Настройки и тариф (PLAN §11): флаги оплаты (§8.2), kzt_markup (§8.5), duplicate_policy
// (§8.3 п. 8), лимиты (§6.4), задержка FAQ (§10), контакт поддержки в ответах бота (§7.2);
// тариф — `plans` (§8.1). Только роль admin
// [уточнить]. Это не каталог, поэтому пишется не через CatalogWriter, а здесь: в одной
// транзакции правка и запись `audit_log` с диффом `{поле: [было, стало]}`. Правка без
// изменений журнал не пишет.
//
// Кэшей у этих значений нет: API читает `app_settings` и действующий тариф из БД на каждый
// запрос (src/catalog/settings.ts, src/paywall.ts), правка действует сразу на всех процессах.

/** `audit_log.entity` настроек и тарифа. */
export const SETTINGS_AUDIT_ENTITY = 'app_settings';
export const PLANS_AUDIT_ENTITY = 'plans';

/** Настройки в виде DTO: numeric(6,2) приходит из pg строкой. */
function settingsDto(row: Settings): AdminSettings {
  return {
    yookassa_enabled_in_bot: row.yookassa_enabled_in_bot,
    yookassa_enabled_in_miniapp: row.yookassa_enabled_in_miniapp,
    stars_enabled: row.stars_enabled,
    kzt_markup_percent: Number(row.kzt_markup_percent),
    duplicate_policy: row.duplicate_policy,
    rate_limit_per_min: row.rate_limit_per_min,
    search_rate_limit_per_min: row.search_rate_limit_per_min,
    faq_delay_s: row.faq_delay_s,
    support_username: row.support_username,
    catalog_version: row.catalog_version,
    updated_at: iso(row.updated_at),
  };
}

async function readSettings(db: Kysely<DB>, forUpdate = false): Promise<Settings> {
  const row = await db
    .selectFrom('app_settings')
    .selectAll()
    .$if(forUpdate, (qb) => qb.forUpdate())
    .executeTakeFirst();
  // Строку вставляет миграция 20260927100100; без неё не работают ни кэш, ни шторка оплаты.
  if (row === undefined) throw new Error('Нет строки app_settings');
  return row;
}

function planDto(row: Plan): AdminPlan {
  return {
    id: row.id,
    title: row.title,
    period_label: row.period_label,
    price_rub: row.price_rub,
    price_xtr: row.price_xtr,
    trial_days: row.trial_days,
    period_days: row.period_days,
    is_active: row.is_active,
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  };
}

export const adminSettingsRoutes: AdminRouteModule = (app, ctx) => {
  const { db } = ctx;

  app.route({
    ...ctx.route(adminSettingsGetRoute),
    handler: async () => settingsDto(await readSettings(db)),
  });

  app.route({
    ...ctx.route(adminSettingsUpdateRoute),
    handler: async (request) => {
      const actor = actorOf(request);
      const patch = request.body;
      return db.transaction().execute(async (trx) => {
        const row = await readSettings(trx, true);
        // Сравнение в форме DTO: kzt_markup_percent — число, а не строка numeric.
        const before = settingsDto(row);
        const changed = changedFields(before, patch);
        if (Object.keys(changed).length === 0) return before;
        const updated = await trx
          .updateTable('app_settings')
          .set(changed)
          .returningAll()
          .executeTakeFirstOrThrow();
        await writeAudit(trx, actor, {
          action: 'update',
          entity: SETTINGS_AUDIT_ENTITY,
          entityId: null,
          diff: diffOf(before, changed),
        });
        return settingsDto(updated);
      });
    },
  });

  app.route({
    ...ctx.route(adminPlanListRoute),
    handler: async (request) => {
      const query = request.query;
      const { offset, limit } = adminPageWindow(query);
      const [counted, rows] = await Promise.all([
        db
          .selectFrom('plans')
          .select((eb) => eb.fn.countAll<number>().as('total'))
          .executeTakeFirstOrThrow(),
        db
          .selectFrom('plans')
          .selectAll()
          .orderBy(orderClause(`plans.${query._sort}`, query._order, 'plans.id'))
          .offset(offset)
          .limit(limit)
          .execute(),
      ]);
      return { items: rows.map(planDto), total: Number(counted.total) };
    },
  });

  app.route({
    ...ctx.route(adminPlanGetRoute),
    handler: async (request) => {
      const row = await db
        .selectFrom('plans')
        .selectAll()
        .where('id', '=', request.params.id)
        .executeTakeFirst();
      if (row === undefined)
        throw new ApiError('not_found', `Тариф ${request.params.id} не найден`);
      return planDto(row);
    },
  });

  // Тариф: цены (₽ в копейках и ⭐) и триал — только поля §11 (`adminPlanUpdateSchema`).
  // Название, подпись и длина периода отсюда не меняются: период у Stars строго 30 дней
  // (§8.1, §19 п. 5), лишние поля тела схема отбрасывает. Действующий тариф ровно один
  // (plans_single_active_idx): его цены уходят в bootstrap, 402 и шторку оплаты. Выключить
  // его нельзя — без действующего тарифа API не соберёт шторку оплаты (src/paywall.ts);
  // включить второй — 409 от уникального индекса.
  app.route({
    ...ctx.route(adminPlanUpdateRoute),
    handler: async (request) => {
      const actor = actorOf(request);
      const id = request.params.id;
      try {
        return await db.transaction().execute(async (trx) => {
          const before = await trx
            .selectFrom('plans')
            .selectAll()
            .where('id', '=', id)
            .forUpdate()
            .executeTakeFirst();
          if (before === undefined) throw new ApiError('not_found', `Тариф ${id} не найден`);
          const changed = changedFields(before, request.body);
          if (changed.is_active === false) {
            throw new AdminApiError('conflict', 'Нельзя выключить действующий тариф', {
              is_active: 'без действующего тарифа не работает шторка оплаты',
            });
          }
          if (Object.keys(changed).length === 0) return planDto(before);
          const updated = await trx
            .updateTable('plans')
            .set(changed)
            .where('id', '=', id)
            .returningAll()
            .executeTakeFirstOrThrow();
          await writeAudit(trx, actor, {
            action: 'update',
            entity: PLANS_AUDIT_ENTITY,
            entityId: id,
            diff: diffOf(before, changed),
          });
          return planDto(updated);
        });
      } catch (error) {
        const mapped = mapDbError(error, { fields: { plans_single_active_idx: 'is_active' } });
        if (mapped === undefined) throw error;
        throw mapped;
      }
    },
  });
};
