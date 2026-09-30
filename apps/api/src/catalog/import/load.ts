import type { Database } from '@tema/db';
import { normalizeCatalogName } from '@tema/domain';
import type { S3Client } from '@tema/storage/s3';
import { UPLOAD_MAX_BYTES, uuidv7 } from '../../admin/uploads.ts';
import type { Logger } from '../../logger.ts';
import { type CatalogActor, CatalogWriteError, type CatalogWriter } from '../writer.ts';
import type { ImportPlan, ImportProduct } from './sadovod.ts';

// Запись плана импорта (sadovod.ts) через CatalogWriter — ту же точку записи, что у админки
// (PLAN §9): проверка входа, журнал `audit_log` от имени системы, версия кэша каталога, задача
// `images.process` в той же транзакции. Решения заказчика 30.09.2026: товары — черновиками,
// поставщики — выключенными, до выборочной проверки в админке; публикация — отдельной командой
// (`publishImport`).
//
// Повторный запуск: поставщик и товар ищутся по `external_ref` (уникален у импортированных,
// миграция 20260930100000) — уже загруженное пропускается и не меняется (правки модератора
// не затираются). Упал на середине — запустить ещё раз.
//
// Фото: файл → S3 `uploads/<uuidv7>.<расширение>` (как загрузка из админки) → `addProductImage`
// в транзакции с товаром; дальше обычная обработка worker. Не удалось записать товар — его
// загрузки удаляются.

/** Импорт — действие системы: `audit_log.actor_id = NULL`. */
const IMPORT_ACTOR: CatalogActor = { adminId: null };

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

const PROGRESS_EVERY = 250;

/** Фото из каталога импорта по пути из плана. */
export interface ImportPhotos {
  /** Размер в байтах; нет файла — `null`. */
  size(path: string): Promise<number | null>;
  read(path: string): Promise<Uint8Array>;
}

export interface ImportDeps {
  readonly db: Database;
  readonly writer: CatalogWriter;
  /** Не нужен сухому прогону. */
  readonly s3: S3Client | null;
  readonly photos: ImportPhotos;
  readonly logger: Logger;
  readonly now?: () => Date;
}

export interface ImportOptions {
  /** Ничего не писать: проверить план против БД и файлов, посчитать. */
  readonly dryRun: boolean;
  /** Сколько товаров грузить одновременно. */
  readonly concurrency?: number;
  /** Не больше стольких новых товаров за запуск (пробный запуск). */
  readonly limit?: number;
}

export interface ImportFailure {
  readonly externalRef: string;
  readonly reason: string;
}

export interface ImportResult {
  readonly dryRun: boolean;
  /** «Корневая / подкатегория», которые завёл (или завёл бы) импорт. */
  readonly categoriesCreated: readonly string[];
  readonly suppliers: { readonly created: number; readonly existing: number };
  readonly products: {
    readonly created: number;
    readonly existing: number;
    readonly failed: number;
    /** Не дошла очередь из-за `limit`. */
    readonly deferred: number;
  };
  readonly photosUploaded: number;
  readonly failures: readonly ImportFailure[];
}

export class ImportError extends Error {
  override readonly name = 'ImportError';
}

function describe(error: unknown): string {
  if (error instanceof CatalogWriteError) {
    const fields = error.fields === undefined ? '' : ` ${JSON.stringify(error.fields)}`;
    return `${error.message}${fields}`;
  }
  return error instanceof Error ? error.message : String(error);
}

/** До `concurrency` задач одновременно, по порядку списка. */
async function eachLimited<T>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      await fn(items[index] as T, index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
}

export async function loadImportPlan(
  deps: ImportDeps,
  plan: ImportPlan,
  options: ImportOptions,
): Promise<ImportResult> {
  const { db, writer, logger } = deps;
  const now = deps.now ?? (() => new Date());
  if (!options.dryRun && deps.s3 === null) throw new ImportError('S3 не настроен (S3_*)');
  const refPrefix = `${plan.source}:`;

  // ─── Категории: корневые — из сидов, подкатегории — заводим недостающие ────────────────
  const roots = await db
    .selectFrom('categories')
    .select(['id', 'title'])
    .where('parent_id', 'is', null)
    .execute();
  const rootIds = new Map(roots.map((row) => [normalizeCatalogName(row.title), row.id]));
  const rootOf = (title: string): string => {
    const id = rootIds.get(title);
    if (id === undefined) {
      throw new ImportError(`нет корневой категории «${title}» — сначала сиды (db:seed)`);
    }
    return id;
  };
  const subId = new Map<string, string | null>();
  const categoriesCreated: string[] = [];
  for (const { category } of plan.suppliers) {
    const key = `${category.root} / ${category.sub}`;
    if (subId.has(key)) continue;
    const parent = rootOf(category.root);
    const existing = await db
      .selectFrom('categories')
      .select('id')
      .where('parent_id', '=', parent)
      .where('title', '=', category.sub)
      .executeTakeFirst();
    if (existing !== undefined) {
      subId.set(key, existing.id);
      continue;
    }
    categoriesCreated.push(key);
    if (options.dryRun) {
      subId.set(key, null);
      continue;
    }
    const created = await writer.createCategory(IMPORT_ACTOR, {
      parent_id: parent,
      title: category.sub,
    });
    subId.set(key, created.id);
  }

  // ─── Поставщики ────────────────────────────────────────────────────────────
  const knownSuppliers = new Map(
    (
      await db
        .selectFrom('suppliers')
        .select(['id', 'external_ref'])
        .where('source', '=', 'import')
        .where('external_ref', 'like', `${refPrefix}%`)
        .execute()
    ).map((row) => [row.external_ref, row.id]),
  );
  const supplierIds = new Map<string, string | null>();
  let suppliersCreated = 0;
  for (const supplier of plan.suppliers) {
    const known = knownSuppliers.get(supplier.externalRef);
    if (known !== undefined) {
      supplierIds.set(supplier.externalRef, known);
      continue;
    }
    suppliersCreated += 1;
    if (options.dryRun) {
      supplierIds.set(supplier.externalRef, null);
      continue;
    }
    const result = await writer.createSupplier(IMPORT_ACTOR, {
      name: supplier.name,
      description: supplier.description,
      // Выключен до публикации (выборочная проверка, решение заказчика 30.09.2026).
      is_active: false,
      category_ids: [rootOf(supplier.category.root)],
      contacts: [{ type: 'telegram', value: supplier.telegram }],
      source: 'import',
      external_ref: supplier.externalRef,
    });
    supplierIds.set(supplier.externalRef, result.supplier.id);
  }

  // ─── Товары ────────────────────────────────────────────────────────────────
  const knownProducts = new Set(
    (
      await db
        .selectFrom('products')
        .select('external_ref')
        .where('source', '=', 'import')
        .where('external_ref', 'like', `${refPrefix}%`)
        .execute()
    ).map((row) => row.external_ref),
  );
  type Job = { product: ImportProduct; supplierId: string | null; categoryId: string | null };
  const pending: Job[] = [];
  let productsExisting = 0;
  for (const supplier of plan.suppliers) {
    const category = subId.get(`${supplier.category.root} / ${supplier.category.sub}`) ?? null;
    for (const product of supplier.products) {
      if (knownProducts.has(product.externalRef)) {
        productsExisting += 1;
        continue;
      }
      pending.push({
        product,
        supplierId: supplierIds.get(supplier.externalRef) ?? null,
        categoryId: category,
      });
    }
  }
  const batch = options.limit === undefined ? pending : pending.slice(0, options.limit);

  const failures: ImportFailure[] = [];
  let created = 0;
  let photosUploaded = 0;
  await eachLimited(
    batch,
    options.concurrency ?? 4,
    async ({ product, supplierId, categoryId }) => {
      const uploaded: string[] = [];
      try {
        for (const path of product.photos) {
          const ext = /\.([A-Za-z0-9]+)$/.exec(path)?.[1]?.toLowerCase() ?? '';
          const contentType = CONTENT_TYPES[ext];
          if (contentType === undefined) throw new ImportError(`формат фото не поддержан: ${path}`);
          const size = await deps.photos.size(path);
          if (size === null) throw new ImportError(`нет файла ${path}`);
          if (size === 0 || size > UPLOAD_MAX_BYTES) {
            throw new ImportError(`размер фото вне 1 Б–${UPLOAD_MAX_BYTES} Б: ${path}`);
          }
          if (options.dryRun || deps.s3 === null) continue;
          const key = `uploads/${uuidv7(now())}.${ext === 'jpeg' ? 'jpg' : ext}`;
          await deps.s3.putObject(key, await deps.photos.read(path), { contentType });
          uploaded.push(key);
        }
        if (!options.dryRun) {
          if (supplierId === null || categoryId === null) {
            throw new ImportError('нет поставщика или подкатегории');
          }
          await writer.transaction(async (w) => {
            const { product: row } = await w.createProduct(IMPORT_ACTOR, {
              supplier_id: supplierId,
              category_id: categoryId,
              title: product.title,
              description: product.description,
              price_rub: product.priceKopecks,
              status: 'draft',
              source: 'import',
              external_ref: product.externalRef,
            });
            for (const key of uploaded) await w.addProductImage(IMPORT_ACTOR, row.id, key);
          });
          photosUploaded += uploaded.length;
        }
        created += 1;
      } catch (error) {
        failures.push({ externalRef: product.externalRef, reason: describe(error) });
        const s3 = deps.s3;
        if (s3 !== null) await Promise.allSettled(uploaded.map((key) => s3.deleteObject(key)));
      }
      const done = created + failures.length;
      if (!options.dryRun && done % PROGRESS_EVERY === 0) {
        logger.info({ done, of: batch.length, failed: failures.length }, 'импорт: товары');
      }
    },
  );

  return {
    dryRun: options.dryRun,
    categoriesCreated,
    suppliers: { created: suppliersCreated, existing: plan.suppliers.length - suppliersCreated },
    products: {
      created,
      existing: productsExisting,
      failed: failures.length,
      deferred: pending.length - batch.length,
    },
    photosUploaded,
    failures,
  };
}

export interface PublishResult {
  readonly published: number;
  /** Черновики без готового фото (обработка идёт или не удалась) — остались черновиками. */
  readonly withoutReadyPhoto: number;
  readonly suppliersActivated: number;
}

/**
 * Публикация после выборочной проверки: черновики импорта с готовым фото → published, их
 * поставщики включаются. Удалённое или архивированное модератором не трогается; черновик без
 * готового фото ждёт следующего запуска.
 */
export async function publishImport(
  deps: Pick<ImportDeps, 'db' | 'writer' | 'logger'>,
  source: string,
): Promise<PublishResult> {
  const { db, writer } = deps;
  const drafts = await db
    .selectFrom('products as p')
    .select((eb) => [
      'p.id',
      'p.supplier_id',
      eb
        .exists(
          eb
            .selectFrom('product_images as i')
            .select('i.id')
            .whereRef('i.product_id', '=', 'p.id')
            .where('i.status', '=', 'ready'),
        )
        .as('ready'),
    ])
    .where('p.source', '=', 'import')
    .where('p.external_ref', 'like', `${source}:%`)
    .where('p.status', '=', 'draft')
    .execute();
  let published = 0;
  let withoutReadyPhoto = 0;
  const suppliers = new Set<string>();
  for (const draft of drafts) {
    if (!draft.ready) {
      withoutReadyPhoto += 1;
      continue;
    }
    await writer.setProductStatus(IMPORT_ACTOR, draft.id, 'published');
    published += 1;
    suppliers.add(draft.supplier_id);
    if (published % PROGRESS_EVERY === 0) {
      deps.logger.info({ published, of: drafts.length }, 'импорт: публикация');
    }
  }
  let suppliersActivated = 0;
  for (const id of suppliers) {
    const row = await db
      .selectFrom('suppliers')
      .select('is_active')
      .where('id', '=', id)
      .executeTakeFirst();
    if (row === undefined || row.is_active) continue;
    await writer.updateSupplier(IMPORT_ACTOR, id, { is_active: true });
    suppliersActivated += 1;
  }
  return { published, withoutReadyPhoto, suppliersActivated };
}
