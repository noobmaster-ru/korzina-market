import type { Database } from '@tema/db';
import { normalizeCatalogName } from '@tema/domain';
import type { S3Client } from '@tema/storage/s3';
import { UPLOAD_MAX_BYTES, uuidv7 } from '../../admin/uploads.ts';
import type { Logger } from '../../logger.ts';
import type { PreparedImage } from '../prepared-image.ts';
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
  /** Нужен для пакета готовых фото даже при сухом прогоне; для старого Excel — только записи. */
  readonly s3: S3Client | null;
  readonly photos: ImportPhotos;
  readonly logger: Logger;
  readonly now?: () => Date;
  /** Пакет уже обработанных images/: предварительная проверка S3 до любых записей. */
  readonly readyImages?: ReadonlyMap<string, PreparedImage>;
}

export interface ImportOptions {
  /** Ничего не писать: проверить план против БД и файлов, посчитать. */
  readonly dryRun: boolean;
  /** Сколько товаров грузить одновременно. */
  readonly concurrency?: number;
  /** Excel: не больше новых товаров; пакет: не больше товаров для создания/добавления фото. */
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
  readonly photosAttached: number;
  readonly avatarsAttached: number;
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
  if (deps.readyImages !== undefined) {
    if (deps.s3 === null)
      throw new ImportError('для проверки готовых фото нужен S3 (даже при --dry-run)');
    await eachLimited([...deps.readyImages.values()], options.concurrency ?? 4, async (image) => {
      const head = await deps.s3?.headObject(image.key);
      if (
        !head ||
        head.contentLength !== image.bytes ||
        head.contentType !== image.contentType ||
        head.etag !== image.md5
      ) {
        throw new ImportError(
          `готовое фото отсутствует или не совпадает с манифестом: ${image.key}`,
        );
      }
    });
  }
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
        .select(['id', 'external_ref', 'avatar_key', 'avatar_upload_key'])
        .where('source', '=', 'import')
        .where('external_ref', 'like', `${refPrefix}%`)
        .execute()
    ).map((row) => [row.external_ref, row]),
  );
  const supplierIds = new Map<string, string | null>();
  let suppliersCreated = 0;
  for (const supplier of plan.suppliers) {
    const known = knownSuppliers.get(supplier.externalRef);
    if (known !== undefined) {
      supplierIds.set(supplier.externalRef, known.id);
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
      contacts:
        supplier.contacts === undefined
          ? [{ type: 'telegram', value: supplier.telegram ?? '' }]
          : [...supplier.contacts],
      source: 'import',
      external_ref: supplier.externalRef,
    });
    supplierIds.set(supplier.externalRef, result.supplier.id);
  }

  let avatarsAttached = 0;
  if (deps.readyImages !== undefined) {
    for (const supplier of plan.suppliers) {
      if (supplier.avatar === undefined) continue;
      const image = deps.readyImages.get(supplier.avatar);
      if (image === undefined) throw new ImportError(`нет метаданных аватара: ${supplier.avatar}`);
      const id = supplierIds.get(supplier.externalRef);
      if (options.dryRun) {
        const known = knownSuppliers.get(supplier.externalRef);
        if (!known || (known.avatar_key === null && known.avatar_upload_key === null))
          avatarsAttached++;
      }
      if (!options.dryRun && id && (await writer.setReadySupplierAvatar(IMPORT_ACTOR, id, image)))
        avatarsAttached++;
    }
  }

  // ─── Товары ────────────────────────────────────────────────────────────────
  const knownProducts = new Map(
    (
      await db
        .selectFrom('products')
        .select(['id', 'external_ref', 'supplier_id'])
        .where('source', '=', 'import')
        .where('external_ref', 'like', `${refPrefix}%`)
        .execute()
    ).map((row) => [row.external_ref, row]),
  );
  type Job = {
    product: ImportProduct;
    supplierId: string | null;
    categoryId: string | null;
    existingId: string | null;
  };
  const pending: Job[] = [];
  let productsExisting = 0;
  for (const supplier of plan.suppliers) {
    const category = subId.get(`${supplier.category.root} / ${supplier.category.sub}`) ?? null;
    for (const product of supplier.products) {
      const known = knownProducts.get(product.externalRef);
      if (known !== undefined) {
        productsExisting += 1;
        if (deps.readyImages === undefined) continue;
        const supplierId = supplierIds.get(supplier.externalRef);
        if (supplierId !== known.supplier_id)
          throw new ImportError(`товар принадлежит другому поставщику: ${product.externalRef}`);
      }
      pending.push({
        product,
        supplierId: supplierIds.get(supplier.externalRef) ?? null,
        categoryId: category,
        existingId: known?.id ?? null,
      });
    }
  }
  const batch = options.limit === undefined ? pending : pending.slice(0, options.limit);

  const failures: ImportFailure[] = [];
  let created = 0;
  let photosUploaded = 0;
  let photosAttached = 0;
  let processed = 0;
  await eachLimited(
    batch,
    options.concurrency ?? 4,
    async ({ product, supplierId, categoryId, existingId }) => {
      const uploaded: string[] = [];
      try {
        if (deps.readyImages !== undefined) {
          const prepared = product.photos.map((key) => {
            const image = deps.readyImages?.get(key);
            if (image === undefined) throw new ImportError(`нет готового фото в манифесте: ${key}`);
            return image;
          });
          if (!options.dryRun) {
            if (supplierId === null || categoryId === null)
              throw new ImportError('нет поставщика или подкатегории');
            const count = await writer.transaction(async (w) => {
              const id =
                existingId ??
                (
                  await w.createProduct(IMPORT_ACTOR, {
                    supplier_id: supplierId,
                    category_id: categoryId,
                    title: product.title,
                    description: product.description,
                    price_rub: product.priceKopecks,
                    status: 'draft',
                    source: 'import',
                    external_ref: product.externalRef,
                  })
                ).product.id;
              let attached = 0;
              for (const image of prepared)
                if ((await w.addReadyProductImage(IMPORT_ACTOR, id, image)).created) attached++;
              return attached;
            });
            photosAttached += count;
          } else {
            const existingKeys =
              existingId === null
                ? []
                : await db
                    .selectFrom('product_images')
                    .select('s3_key')
                    .where('product_id', '=', existingId)
                    .where('status', '=', 'ready')
                    .execute();
            const knownKeys = new Set(existingKeys.map((i) => i.s3_key));
            photosAttached += new Set(
              prepared.map((i) => i.key).filter((key) => !knownKeys.has(key)),
            ).size;
          }
          if (existingId === null) created++;
          return;
        }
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
      } finally {
        processed++;
        if (!options.dryRun && processed % PROGRESS_EVERY === 0) {
          logger.info(
            { done: processed, of: batch.length, failed: failures.length },
            'импорт: товары',
          );
        }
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
    photosAttached,
    avatarsAttached,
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
  externalRefs?: readonly string[],
): Promise<PublishResult> {
  const { db, writer } = deps;
  if (externalRefs?.length === 0)
    return { published: 0, withoutReadyPhoto: 0, suppliersActivated: 0 };
  let query = db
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
    .where('p.status', '=', 'draft');
  if (externalRefs !== undefined) query = query.where('p.external_ref', 'in', externalRefs);
  const drafts = await query.execute();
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
