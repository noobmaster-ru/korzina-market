import { createHash } from 'node:crypto';
import type { ImgproxySigner } from '@tema/storage';
import { z } from 'zod';
import type { Logger } from '../logger.ts';
import type { Valkey } from '../valkey.ts';

// Кэш ответов каталога в Valkey (§6.4): ключ — версия каталога (`app_settings.catalog_version`,
// её поднимает триггер БД при COMMIT любой правки каталога), поэтому явная инвалидация не нужна:
// после правки запросы идут под новым ключом, старые записи истекают по TTL.
//
// В общий кэш попадают только ответы без пользовательских полей (§6.1 п. 2, §6.2 «DTO товара»):
// сердца клиент ставит по наборам id из bootstrap. Ответ, который зависит от доступа (поиск:
// `supplier_tsv` только с доступом, §6.3), кладётся под отдельный вариант ключа.

/**
 * Формат записей. Поднять, если меняется смысл ответа при той же схеме (например, другой пресет
 * картинок). Схема ответа и конфигурация imgproxy входят в ключ сами (`namespace`).
 */
const CACHE_FORMAT = 1;

/** Сколько живёт запись. Версия меняется при каждой правке — старые ключи просто истекают. */
export const CATALOG_CACHE_TTL_S = 3_600;

const KEY_PREFIX = 'catalog:';

/** Выдача каталога с общим кэшем: имя, схема ответа и пространство ключей/ETag. */
export interface CacheSlot<T> {
  readonly name: string;
  /** Хеш формата, имени, JSON-схемы ответа и конфигурации imgproxy. */
  readonly namespace: string;
  /** Схема значения (`null` — «не найдено», тоже кэшируется). */
  readonly schema: z.ZodType<T | null>;
}

export interface CacheLookup<T> {
  readonly version: number;
  /** Всё, от чего зависит ответ: id, сортировка, курсор, вариант доступа. Без пользователя. */
  readonly params: readonly unknown[];
  /** Чтение из БД при промахе. `null` — «не найдено» (404), кэшируется так же. */
  readonly load: () => Promise<T | null>;
}

export interface CatalogCache {
  /** Слот выдачи по имени (повторный вызов с тем же именем возвращает тот же слот). */
  slot<T>(name: string, schema: z.ZodType<T>): CacheSlot<T>;
  get<T>(slot: CacheSlot<T>, lookup: CacheLookup<T>): Promise<T | null>;
}

export interface CatalogCacheOptions {
  readonly valkey: Valkey;
  readonly logger: Logger;
  /**
   * Отпечаток конфигурации подписи картинок (ключ, соль, источник): в ответах лежат подписанные
   * URL imgproxy (§5.4), после смены ключа старые записи недействительны.
   */
  readonly imageFingerprint: string;
  readonly ttlSeconds?: number;
}

function digest(text: string, length: number): string {
  return createHash('sha256').update(text).digest('base64url').slice(0, length);
}

/** Ключ записи в Valkey (экспорт — для тестов). */
export function cacheKey(slot: CacheSlot<unknown>, version: number, params: readonly unknown[]) {
  return `${KEY_PREFIX}${slot.namespace}:v${version}:${digest(JSON.stringify(params), 22)}`;
}

export function createCatalogCache(options: CatalogCacheOptions): CatalogCache {
  const { valkey, logger } = options;
  const ttlSeconds = options.ttlSeconds ?? CATALOG_CACHE_TTL_S;
  // Одновременные промахи по одному ключу (первые запросы после правки каталога) ждут один
  // запрос к БД, а не идут в неё каждый (защита от stampede в пределах процесса).
  const inflight = new Map<string, Promise<unknown>>();

  async function read(key: string): Promise<string | null> {
    try {
      return await valkey.get(key);
    } catch (err) {
      // Кэш — ускорение, а не источник данных: при сбое Valkey отвечаем из БД.
      logger.warn({ err }, 'catalog cache: чтение не удалось');
      return null;
    }
  }

  async function write(key: string, value: string): Promise<void> {
    try {
      await valkey.set(key, value, 'EX', ttlSeconds);
    } catch (err) {
      logger.warn({ err }, 'catalog cache: запись не удалась');
    }
  }

  const slots = new Map<string, CacheSlot<unknown>>();

  return {
    slot<T>(name: string, schema: z.ZodType<T>): CacheSlot<T> {
      const existing = slots.get(name);
      if (existing !== undefined) return existing as CacheSlot<T>;
      const shape = JSON.stringify(z.toJSONSchema(schema, { io: 'output' }));
      const slot: CacheSlot<T> = {
        name,
        namespace: `${name}.${digest(`${CACHE_FORMAT}|${name}|${shape}|${options.imageFingerprint}`, 10)}`,
        schema: schema.nullable(),
      };
      slots.set(name, slot as CacheSlot<unknown>);
      return slot;
    },

    get<T>(slot: CacheSlot<T>, lookup: CacheLookup<T>): Promise<T | null> {
      const key = cacheKey(slot, lookup.version, lookup.params);
      const pending = inflight.get(key);
      if (pending !== undefined) return pending as Promise<T | null>;

      const promise = (async () => {
        const raw = await read(key);
        if (raw !== null) {
          let parsed: unknown;
          try {
            parsed = JSON.parse(raw);
          } catch {
            parsed = undefined;
          }
          // Запись проверяется схемой: битую или чужую не отдаём, а перечитываем из БД.
          const result = slot.schema.safeParse(parsed);
          if (result.success) return result.data;
          logger.warn({ key }, 'catalog cache: запись не прошла схему, перечитываем');
        }
        const value = await lookup.load();
        await write(key, JSON.stringify(value));
        return value;
      })().finally(() => inflight.delete(key));

      inflight.set(key, promise);
      return promise;
    },
  };
}

/**
 * ETag общего ответа (§5.3: HTTP-кэш и persist вместо Service Worker на iOS): ответ определяется
 * слотом, версией каталога и вариантом (доступ для поиска) — байты не хешируем. Слабый: тело
 * при той же версии совпадает по смыслу, а не побайтно гарантированно.
 */
export function slotEtag(slot: CacheSlot<unknown>, version: number, variant?: string): string {
  return `W/"${slot.namespace}.${version}${variant === undefined ? '' : `.${variant}`}"`;
}

// Один кэш на приложение: маршруты каталога и bootstrap получают один и тот же `RouteContext`
// и делят записи и защиту от stampede.
const byContext = new WeakMap<object, CatalogCache>();

/** Кэш каталога приложения; отпечаток конфигурации картинок — подпись пробного URL imgproxy. */
export function sharedCatalogCache(
  ctx: { readonly valkey: Valkey; readonly imgproxy: ImgproxySigner },
  logger: Logger,
): CatalogCache {
  let cache = byContext.get(ctx);
  if (cache === undefined) {
    cache = createCatalogCache({
      valkey: ctx.valkey,
      logger,
      imageFingerprint: ctx.imgproxy.url('fingerprint', 'card'),
    });
    byContext.set(ctx, cache);
  }
  return cache;
}
