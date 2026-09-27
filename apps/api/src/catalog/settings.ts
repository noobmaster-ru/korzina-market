import type { Database } from '@tema/db';
import type { FastifyRequest } from 'fastify';

// Настройки, которые нужны почти каждому запросу каталога (§6.4): версия каталога — ключ кэша
// ответов и ETag, лимиты — rate limit по users.id. Одна строка `app_settings` по PK — один
// короткий запрос; в пределах HTTP-запроса он делается один раз (хук лимита и обработчик
// делят результат).
//
// Версию читаем из БД на каждый запрос, а не кэшируем в процессе: её поднимает триггер при
// COMMIT правки каталога (миграция settings_and_admin), и ответ сразу после правки в админке
// уже новый — на обоих процессах API (§13.1), без окна устаревания.

export interface CatalogSettings {
  /** `app_settings.catalog_version`: растёт при любой правке каталога (§6.4). */
  readonly catalogVersion: number;
  /** Общий лимит запросов в минуту на пользователя (§6.4, по умолчанию 120). */
  readonly rateLimitPerMin: number;
  /** Лимит поиска в минуту на пользователя (§6.4, по умолчанию 30). */
  readonly searchRateLimitPerMin: number;
}

export async function loadCatalogSettings(db: Database): Promise<CatalogSettings> {
  const row = await db
    .selectFrom('app_settings')
    .select(['catalog_version', 'rate_limit_per_min', 'search_rate_limit_per_min'])
    .executeTakeFirst();
  if (row === undefined) {
    // Строку вставляет миграция; без неё не работают ни кэш, ни шторка оплаты.
    throw new Error('Нет строки app_settings');
  }
  return {
    catalogVersion: row.catalog_version,
    rateLimitPerMin: row.rate_limit_per_min,
    searchRateLimitPerMin: row.search_rate_limit_per_min,
  };
}

const byRequest = new WeakMap<FastifyRequest, Promise<CatalogSettings>>();

/** Настройки на время одного HTTP-запроса: первый вызов читает БД, остальные ждут его же. */
export function requestSettings(db: Database, request: FastifyRequest): Promise<CatalogSettings> {
  let settings = byRequest.get(request);
  if (settings === undefined) {
    settings = loadCatalogSettings(db);
    byRequest.set(request, settings);
  }
  return settings;
}
