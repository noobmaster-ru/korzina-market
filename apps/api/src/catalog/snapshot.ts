import {
  type CatalogDto,
  type CategoryNodeDto,
  catalogSchema,
  type TileDto,
} from '@tema/contracts';
import type { Database, TileTargetType } from '@tema/db';
import type { ImgproxySigner } from '@tema/storage';
import type { CatalogCache } from './cache.ts';

// Плитки и дерево категорий с версией каталога (§6.1 п. 2, §6.4): уходят в bootstrap, плитки —
// ещё и в `GET /v1/tiles`. Ответ общий для всех пользователей, без пользовательских полей,
// поэтому кэшируется в Valkey по `catalog_version` (`cachedCatalogSnapshot`).

/**
 * Снимок каталога: активные категории (корневые — чипы фильтра поставщиков [9315]) и плитки
 * [9294/9297] в порядке `sort_order`. Плитка на выключенную категорию скрыта.
 *
 * `version` — версия, которую вызывающий код прочитал ДО загрузки (./settings.ts): она же ключ
 * кэша и ETag. Своего чтения `catalog_version` здесь нет: параллельное чтение на другом
 * соединении могло вернуть версию новее данных (правка закоммичена между запросами), и ответ
 * со старыми плитками лёг бы в кэш с новой версией в теле. Так данные не старше версии.
 * Плитки и категории читаются одним снимком БД (REPEATABLE READ, только чтение), чтобы плитка
 * и её категория были из одного состояния каталога.
 */
export async function loadCatalogSnapshot(
  db: Database,
  imgproxy: ImgproxySigner,
  version: number,
): Promise<CatalogDto> {
  const { categories, tiles } = await db
    .transaction()
    .setIsolationLevel('repeatable read')
    .setAccessMode('read only')
    .execute(async (trx) => ({
      categories: await trx
        .selectFrom('categories')
        .select(['id', 'parent_id', 'title'])
        .where('is_active', '=', true)
        .orderBy('sort_order')
        .orderBy('id')
        .execute(),
      tiles: await trx
        .selectFrom('tiles')
        .leftJoin('categories as c', 'c.id', 'tiles.target_id')
        .leftJoin('categories as p', 'p.id', 'c.parent_id')
        .select([
          'tiles.id',
          'tiles.title',
          'tiles.image_key',
          'tiles.target_type',
          'tiles.target_id',
        ])
        .where((eb) =>
          eb.or([
            eb('tiles.target_type', '!=', 'category'),
            eb.and([
              eb('c.is_active', '=', true),
              eb.or([eb('c.parent_id', 'is', null), eb('p.is_active', '=', true)]),
            ]),
          ]),
        )
        .orderBy('tiles.sort_order')
        .orderBy('tiles.id')
        .execute(),
    }));

  const roots = new Map<string, CategoryNodeDto>();
  for (const category of categories) {
    if (category.parent_id === null) {
      roots.set(category.id, { id: category.id, title: category.title, children: [] });
    }
  }
  for (const category of categories) {
    if (category.parent_id !== null) {
      // Подкатегория выключенной корневой не попадает: корня нет в `roots`.
      roots.get(category.parent_id)?.children.push({ id: category.id, title: category.title });
    }
  }

  return {
    version,
    tiles: tiles.map(
      (tile): TileDto => ({
        id: tile.id,
        title: tile.title,
        image: tile.image_key === null ? null : imgproxy.sources(tile.image_key, 'tile'),
        target: tileTarget(tile.target_type, tile.target_id),
      }),
    ),
    categories: [...roots.values()],
  };
}

/** Цель плитки; `target_id` задан ровно для `category` (CHECK `tiles_target_check`). */
function tileTarget(type: TileTargetType, targetId: string | null): TileDto['target'] {
  switch (type) {
    case 'category':
      if (targetId === null) throw new Error('tiles: category без target_id');
      return { type: 'category', category_id: targetId };
    case 'promo':
      return { type: 'promo' };
    case 'suppliers':
      return { type: 'suppliers' };
  }
}

/** Имя слота снимка в кэше каталога: общее у bootstrap и `GET /v1/tiles`. */
export const SNAPSHOT_SLOT = 'snapshot';

/**
 * Снимок каталога из кэша Valkey по версии `version` (§6.4); при промахе — из БД.
 * `version` читает вызывающий код (./settings.ts) — она же ключ кэша и ETag.
 */
export async function cachedCatalogSnapshot(
  cache: CatalogCache,
  db: Database,
  imgproxy: ImgproxySigner,
  version: number,
): Promise<CatalogDto> {
  const snapshot = await cache.get(cache.slot(SNAPSHOT_SLOT, catalogSchema), {
    version,
    params: [],
    load: () => loadCatalogSnapshot(db, imgproxy, version),
  });
  if (snapshot === null) throw new Error('снимок каталога не может быть пустым');
  return snapshot;
}
