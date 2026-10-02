import {
  adminCategoryCreateSchema,
  adminCategoryReorderSchema,
  adminCategoryUpdateSchema,
  adminFaqItemCreateSchema,
  adminFaqItemUpdateSchema,
  adminProductCreateSchema,
  adminProductUpdateSchema,
  adminSupplierCreateSchema,
  adminSupplierUpdateSchema,
  adminTileCreateSchema,
  adminTileUpdateSchema,
  attachUploadBodySchema,
  type ContactWarning,
  productStatusSchema,
  reorderBodySchema,
} from '@tema/contracts';
import {
  CATALOG_SOURCES,
  type Category,
  type ContactType,
  type Database,
  type DB,
  type FaqItem,
  type ImagesProcessJob,
  type Product,
  type ProductImage,
  type ProductStatus,
  type Supplier,
  type SupplierContact,
  type Tile,
} from '@tema/db';
import { findContactsInText, normalizeCatalogName, validateContact } from '@tema/domain';
import { type Kysely, sql } from 'kysely';
import { z } from 'zod';
import { type PreparedImage, preparedImageSchema } from './prepared-image.ts';
import {
  badRequest,
  type CatalogErrorContext,
  conflict,
  mapDbError,
  notFound,
  parseInput,
} from './writer-errors.ts';
import type { CatalogJobs } from './writer-jobs.ts';
import {
  type AuditDiff,
  applyOrder,
  type CatalogActor,
  changedFields,
  diffOf,
  nextSortOrder,
  type OrderScope,
  sameValue,
  snapshotDiff,
  writeAudit,
} from './writer-support.ts';

// CatalogWriter (PLAN §9 «Задел под импорт»): единственная точка записи в каталог — админка
// (§11) сейчас, импорт из каналов и кабинет поставщика потом. Каждая операция:
// - проверяет вход контрактными схемами (@tema/contracts, admin/*) → 400 с `fields`;
// - нормализует тексты: имена поставщиков — NFC (§6.2, CHECK в БД), остальные тексты тоже NFC,
//   чтобы поиск (§6.3) не зависел от способа ввода;
// - проверяет контакты поставщика (`validateContact`) и ищет контакты в тексте товара
//   (`findContactsInText`, §6.2 п. 4) и в имени поставщика (оно видно без доступа) — это
//   предупреждение модератору, запись не блокируется;
// - пишет правку, задачу `images.process` (§10) и `audit_log` (§11) в ОДНОЙ транзакции;
// - версию кэша каталога (§6.4) поднимает триггер БД `bump_catalog_version` при COMMIT
//   (миграция 20260927100100) — ровно один раз на транзакцию, вручную не нужно.
//
// Несколько операций в одной транзакции (пакет импорта) — `writer.transaction(async (w) => …)`.
// Картинки: writer ставит задачу; `image_key`/`avatar_*`/строку `product_images` заполняет worker
// после обработки (apps/worker/src/images/process-job.ts). У аватара, картинки категории и плитки
// своей строки нет — ожидаемую загрузку (`avatar_upload_key`/`image_upload_key`, миграция
// 20260927100300) writer пишет в строку сущности в той же транзакции, что и задачу, а удаление
// картинки её обнуляет: worker пишет результат, только если загрузка всё ещё ожидается, и старая
// задача не перезапишет более новую или удалённую картинку. Товар стал Hot — задача
// `product_hot` прогревает пресет `hot` у готовых фото (§5.4).

// Всё для вызывающего кода — из этого модуля: ошибки, актор, постановка задач.
export {
  type CatalogErrorContext,
  CatalogWriteError,
  type CatalogWriteErrorCode,
} from './writer-errors.ts';
export {
  type CatalogJobs,
  type CatalogJobsOptions,
  IMAGE_JOB_PRIORITY,
  kyselyJobExecutor,
  type PgBossExecutor,
  type PgBossSender,
  pgBossCatalogJobs,
} from './writer-jobs.ts';
export type { AuditDiff, CatalogActor } from './writer-support.ts';

// ─── Входные схемы ─────────────────────────────────────────────────────────

/** Поля будущего импорта [решение 1]: админка их не передаёт (manual, без внешнего id). */
const importFields = {
  source: z.enum(CATALOG_SOURCES).default('manual'),
  external_ref: z.string().trim().min(1).max(200).nullable().default(null),
};

export const catalogSupplierCreateSchema = adminSupplierCreateSchema.safeExtend(importFields);
export const catalogProductCreateSchema = adminProductCreateSchema.safeExtend(importFields);

export type CategoryCreateInput = z.input<typeof adminCategoryCreateSchema>;
export type CategoryUpdateInput = z.input<typeof adminCategoryUpdateSchema>;
export type CategoryReorderInput = z.input<typeof adminCategoryReorderSchema>;
export type TileCreateInput = z.input<typeof adminTileCreateSchema>;
export type TileUpdateInput = z.input<typeof adminTileUpdateSchema>;
export type FaqItemCreateInput = z.input<typeof adminFaqItemCreateSchema>;
export type FaqItemUpdateInput = z.input<typeof adminFaqItemUpdateSchema>;
export type SupplierCreateInput = z.input<typeof catalogSupplierCreateSchema>;
export type SupplierUpdateInput = z.input<typeof adminSupplierUpdateSchema>;
export type ProductCreateInput = z.input<typeof catalogProductCreateSchema>;
export type ProductUpdateInput = z.input<typeof adminProductUpdateSchema>;

// ─── Результаты ────────────────────────────────────────────────────────────

/** Товар без служебных tsvector-колонок поиска. */
export type ProductRow = Omit<Product, 'search_tsv' | 'supplier_tsv'>;

export interface ProductWriteResult {
  readonly product: ProductRow;
  /** Контакты в названии и описании (§6.2 п. 4) — показать модератору. */
  readonly contact_warnings: ContactWarning[];
}

/** Контакт в имени поставщика — то же предупреждение, что у товара, но по полю `name`. */
export interface SupplierContactWarning extends Omit<ContactWarning, 'field'> {
  readonly field: 'name';
}

export interface SupplierWriteResult {
  readonly supplier: Supplier;
  /** Корневые категории [9315], в порядке id. */
  readonly category_ids: string[];
  /** Контакты в порядке показа (нормализованные ссылки). */
  readonly contacts: SupplierContact[];
  /** Контакты в имени поставщика — показать модератору (см. `supplierContactWarnings`). */
  readonly contact_warnings: SupplierContactWarning[];
}

export interface CatalogWriter {
  /**
   * Несколько операций в одной транзакции: всё или ничего (импорт, §9). Внутри — тот же
   * интерфейс; вложенный `transaction` не открывает новую транзакцию.
   */
  transaction<T>(fn: (writer: CatalogWriter) => Promise<T>): Promise<T>;

  // Категории: дерево в 2 уровня [9297–9299], товары — только в подкатегориях.
  createCategory(actor: CatalogActor, input: CategoryCreateInput): Promise<Category>;
  updateCategory(actor: CatalogActor, id: string, input: CategoryUpdateInput): Promise<Category>;
  /** 409 — есть подкатегории, товары или плитка на категорию. */
  deleteCategory(actor: CatalogActor, id: string): Promise<void>;
  /** Порядок внутри одного родителя; нужны все id этого набора. */
  reorderCategories(actor: CatalogActor, input: CategoryReorderInput): Promise<void>;
  /** Картинка (пресет `thumb`): ставит `images.process`, `image_key` запишет worker. */
  setCategoryImage(actor: CatalogActor, id: string, uploadKey: string): Promise<void>;
  removeCategoryImage(actor: CatalogActor, id: string): Promise<Category>;

  // Плитки: один набор и порядок для главной и каталога [9294/9297].
  createTile(actor: CatalogActor, input: TileCreateInput): Promise<Tile>;
  updateTile(actor: CatalogActor, id: string, input: TileUpdateInput): Promise<Tile>;
  deleteTile(actor: CatalogActor, id: string): Promise<void>;
  /** Можно передать часть набора — см. `applyOrder`. */
  reorderTiles(actor: CatalogActor, ids: readonly string[]): Promise<void>;
  setTileImage(actor: CatalogActor, id: string, uploadKey: string): Promise<void>;
  removeTileImage(actor: CatalogActor, id: string): Promise<Tile>;

  // FAQ приложения [9306–9313].
  createFaqItem(actor: CatalogActor, input: FaqItemCreateInput): Promise<FaqItem>;
  updateFaqItem(actor: CatalogActor, id: string, input: FaqItemUpdateInput): Promise<FaqItem>;
  deleteFaqItem(actor: CatalogActor, id: string): Promise<void>;
  reorderFaqItems(actor: CatalogActor, ids: readonly string[]): Promise<void>;

  // Поставщики [9314–9317]: категории и контакты — часть записи, заменяются целиком.
  createSupplier(actor: CatalogActor, input: SupplierCreateInput): Promise<SupplierWriteResult>;
  updateSupplier(
    actor: CatalogActor,
    id: string,
    input: SupplierUpdateInput,
  ): Promise<SupplierWriteResult>;
  /** 409 — у поставщика есть товары (их не удалить каскадом: сначала товары или is_active). */
  deleteSupplier(actor: CatalogActor, id: string): Promise<void>;
  reorderSuppliers(actor: CatalogActor, ids: readonly string[]): Promise<void>;
  /** Аватар (пресеты `supplier-thumb`, `supplier-hero`): задача `images.process`. */
  setSupplierAvatar(actor: CatalogActor, id: string, uploadKey: string): Promise<void>;
  /** Импорт готового images/: сохраняет прежний/ожидающий аватар модератора. */
  setReadySupplierAvatar(actor: CatalogActor, id: string, image: PreparedImage): Promise<boolean>;
  removeSupplierAvatar(actor: CatalogActor, id: string): Promise<SupplierWriteResult>;

  // Товары: статусы draft/published/archived, Hot, цена и старая цена [9318], фото.
  createProduct(actor: CatalogActor, input: ProductCreateInput): Promise<ProductWriteResult>;
  updateProduct(
    actor: CatalogActor,
    id: string,
    input: ProductUpdateInput,
  ): Promise<ProductWriteResult>;
  /** Публикация, снятие с публикации, архив — то же, что `updateProduct(id, {status})`. */
  setProductStatus(
    actor: CatalogActor,
    id: string,
    status: ProductStatus,
  ): Promise<ProductWriteResult>;
  deleteProduct(actor: CatalogActor, id: string): Promise<void>;
  /** Строка `product_images` в статусе pending + задача `images.process` (в конец порядка). */
  addProductImage(actor: CatalogActor, productId: string, uploadKey: string): Promise<ProductImage>;
  /** Готовое фото из S3; повтор по ключу не добавляет строку и не меняет порядок. */
  addReadyProductImage(
    actor: CatalogActor,
    productId: string,
    image: PreparedImage,
  ): Promise<{ image: ProductImage; created: boolean }>;
  deleteProductImage(actor: CatalogActor, productId: string, imageId: string): Promise<void>;
  /** Все id фото товара в нужном порядке; первое — обложка карточки. */
  reorderProductImages(
    actor: CatalogActor,
    productId: string,
    ids: readonly string[],
  ): Promise<void>;
}

export interface CatalogWriterDeps {
  readonly db: Database;
  /** Постановка `images.process` в той же транзакции (`pgBossCatalogJobs`). */
  readonly jobs: CatalogJobs;
}

// ─── Помощники ─────────────────────────────────────────────────────────────

/** Текст каталога: NFC и без пробелов по краям. */
const text = (value: string): string => normalizeCatalogName(value);
/** Необязательный текст: пустая строка — NULL. */
const optionalText = (value: string | null): string | null => {
  if (value === null) return null;
  const normalized = text(value);
  return normalized === '' ? null : normalized;
};

const uuidListSchema = reorderBodySchema.shape.ids;

const PRODUCT_COLUMNS = [
  'id',
  'supplier_id',
  'category_id',
  'title',
  'description',
  'price_rub',
  'old_price_rub',
  'is_hot',
  'status',
  'source',
  'external_ref',
  'published_at',
  'created_at',
  'updated_at',
] as const;

const CATEGORY_AUDIT = ['parent_id', 'title', 'sort_order', 'is_active', 'image_key'] as const;
const TILE_AUDIT = ['title', 'target_type', 'target_id', 'sort_order', 'image_key'] as const;
const FAQ_AUDIT = ['question', 'answer_blocks', 'sort_order', 'is_active'] as const;
const SUPPLIER_AUDIT = [
  'name',
  'description',
  'sort_order',
  'is_active',
  'is_top',
  'source',
  'external_ref',
  'avatar_key',
] as const;
const PRODUCT_AUDIT = [
  'supplier_id',
  'category_id',
  'title',
  'description',
  'price_rub',
  'old_price_rub',
  'is_hot',
  'status',
  'source',
  'external_ref',
] as const;

const CONTACT_REASONS = {
  empty: 'пустое значение',
  too_long: 'слишком длинное значение',
  invalid_format: 'неверный формат для этого типа контакта',
} as const;

/**
 * Предупреждения модератору: `@username`, `t.me/`, `tg://`, телефоны в названии и описании
 * товара (§6.2 п. 4). Та же функция нужна admin API для GET товара.
 */
export function productContactWarnings(product: {
  readonly title: string;
  readonly description: string | null;
}): ContactWarning[] {
  const warnings: ContactWarning[] = [];
  for (const field of ['title', 'description'] as const) {
    const value = product[field];
    if (!value) continue;
    for (const found of findContactsInText(value)) {
      warnings.push({ field, kind: found.kind, match: found.match });
    }
  }
  return warnings;
}

/**
 * Предупреждения модератору: `@username`, `t.me/`, `tg://`, телефоны в имени поставщика. Имя
 * видно и без доступа — в карточке товара (`supplier {id, name}`, §19 п. 17), поэтому контакт в
 * нём ушёл бы мимо paywall [решение 5]. Расширение правила 4 §6.2 (там — только текст товара)
 * по ревью безопасности этапа 1 [уточнить у заказчика]; запись не блокируется, как и у товара.
 */
export function supplierContactWarnings(supplier: {
  readonly name: string;
}): SupplierContactWarning[] {
  return findContactsInText(supplier.name).map((found) => ({
    field: 'name',
    kind: found.kind,
    match: found.match,
  }));
}

function normalizeContacts(
  contacts: readonly { readonly type: ContactType; readonly value: string }[],
): { type: ContactType; value: string }[] {
  const fields: Record<string, string> = {};
  const normalized = contacts.map((contact, index) => {
    const result = validateContact(contact.type, contact.value);
    if (!result.ok) {
      fields[`contacts.${index}.value`] = CONTACT_REASONS[result.reason];
      return { type: contact.type, value: contact.value };
    }
    return { type: contact.type, value: result.value };
  });
  if (Object.keys(fields).length > 0) throw badRequest('Контакты не прошли проверку', fields);
  return normalized;
}

function uploadKeyOf(uploadKey: string): string {
  return parseInput(attachUploadBodySchema, { upload_key: uploadKey }).upload_key;
}

function uuidOf(id: string, field = 'id'): string {
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) throw badRequest('Неверный идентификатор', { [field]: 'ожидается uuid' });
  return parsed.data;
}

/**
 * Журнал удаления картинки: ключ обработанной картинки и/или ожидаемая загрузка (её задача в
 * очереди после удаления уже ничего не запишет).
 */
function removedImageDiff(
  key: string | null,
  uploadKey: string | null,
  keyField: 'image_key' | 'avatar_key' = 'image_key',
): AuditDiff {
  return {
    ...(key === null ? {} : { [keyField]: [key, null] }),
    ...(uploadKey === null ? {} : { upload_key: [uploadKey, null] }),
  };
}

const siblingsScope = (parentId: string | null): OrderScope => ({
  table: 'categories',
  where:
    parentId === null ? sql<boolean>`parent_id IS NULL` : sql<boolean>`parent_id = ${parentId}`,
});
const TILES_SCOPE: OrderScope = { table: 'tiles', where: null };
const FAQ_SCOPE: OrderScope = { table: 'faq_items', where: null };
const SUPPLIERS_SCOPE: OrderScope = { table: 'suppliers', where: null, tieBreak: 'name' };
const imagesScope = (productId: string): OrderScope => ({
  table: 'product_images',
  where: sql<boolean>`product_id = ${productId}`,
});

// ─── Реализация ────────────────────────────────────────────────────────────

export function createCatalogWriter(deps: CatalogWriterDeps): CatalogWriter {
  return bindWriter(deps, deps.db);
}

function bindWriter(deps: CatalogWriterDeps, executor: Kysely<DB>): CatalogWriter {
  /** Операция в транзакции (своей или внешней) с переводом ошибок БД в ответы API. */
  async function run<T>(
    fn: (trx: Kysely<DB>) => Promise<T>,
    context?: CatalogErrorContext,
  ): Promise<T> {
    try {
      return executor.isTransaction ? await fn(executor) : await executor.transaction().execute(fn);
    } catch (error) {
      throw mapDbError(error, context) ?? error;
    }
  }

  // ─── Чтение и блокировка записей ───

  async function lockCategory(trx: Kysely<DB>, id: string): Promise<Category> {
    const row = await trx
      .selectFrom('categories')
      .selectAll()
      .where('id', '=', uuidOf(id))
      .forUpdate()
      .executeTakeFirst();
    if (row === undefined) throw notFound('Категория', id);
    return row;
  }

  async function lockTile(trx: Kysely<DB>, id: string): Promise<Tile> {
    const row = await trx
      .selectFrom('tiles')
      .selectAll()
      .where('id', '=', uuidOf(id))
      .forUpdate()
      .executeTakeFirst();
    if (row === undefined) throw notFound('Плитка', id);
    return row;
  }

  async function lockFaqItem(trx: Kysely<DB>, id: string): Promise<FaqItem> {
    const row = await trx
      .selectFrom('faq_items')
      .selectAll()
      .where('id', '=', uuidOf(id))
      .forUpdate()
      .executeTakeFirst();
    if (row === undefined) throw notFound('Вопрос FAQ', id);
    return row;
  }

  async function lockSupplier(trx: Kysely<DB>, id: string): Promise<Supplier> {
    const row = await trx
      .selectFrom('suppliers')
      .selectAll()
      .where('id', '=', uuidOf(id))
      .forUpdate()
      .executeTakeFirst();
    if (row === undefined) throw notFound('Поставщик', id);
    return row;
  }

  async function lockProduct(trx: Kysely<DB>, id: string): Promise<ProductRow> {
    const row = await trx
      .selectFrom('products')
      .select(PRODUCT_COLUMNS)
      .where('id', '=', uuidOf(id))
      .forUpdate()
      .executeTakeFirst();
    if (row === undefined) throw notFound('Товар', id);
    return row;
  }

  /** Родитель подкатегории: существует и сам корневой (дерево в 2 уровня). */
  async function assertParent(trx: Kysely<DB>, parentId: string, selfId?: string): Promise<void> {
    if (parentId === selfId) {
      throw badRequest('Категория не может быть своим родителем', {
        parent_id: 'категория не может быть своим родителем',
      });
    }
    const parent = await trx
      .selectFrom('categories')
      .select(['id', 'parent_id'])
      .where('id', '=', uuidOf(parentId, 'parent_id'))
      .executeTakeFirst();
    if (parent === undefined) {
      throw badRequest('Родительская категория не найдена', { parent_id: 'не найдена' });
    }
    if (parent.parent_id !== null) {
      throw badRequest('Допустимо 2 уровня категорий', {
        parent_id: 'родитель должен быть корневой категорией',
      });
    }
  }

  /** На категорию не ведёт ни одна плитка — иначе она должна остаться корневой. */
  async function assertNoTiles(trx: Kysely<DB>, categoryId: string): Promise<void> {
    const tile = await trx
      .selectFrom('tiles')
      .select('id')
      .where('target_id', '=', categoryId)
      .executeTakeFirst();
    if (tile !== undefined) {
      throw badRequest('На категорию ведёт плитка: она должна остаться корневой', {
        parent_id: 'на категорию ведёт плитка — сначала перенаправьте или удалите плитку',
      });
    }
  }

  /** Корневые категории: существуют и корневые [9315]. */
  async function assertRootCategories(
    trx: Kysely<DB>,
    ids: readonly string[],
    field: string,
  ): Promise<void> {
    if (ids.length === 0) return;
    const rows = await trx
      .selectFrom('categories')
      .select(['id', 'parent_id'])
      .where('id', 'in', [...ids])
      .execute();
    const found = new Map(rows.map((row) => [row.id, row.parent_id]));
    const missing = ids.filter((id) => !found.has(id));
    if (missing.length > 0) {
      throw badRequest('Категория не найдена', { [field]: `не найдена: ${missing.join(', ')}` });
    }
    const nested = ids.filter((id) => found.get(id) !== null);
    if (nested.length > 0) {
      throw badRequest('Нужна корневая категория', {
        [field]: `только корневые категории, подкатегории: ${nested.join(', ')}`,
      });
    }
  }

  /** Подкатегория для товара (§9: товары только в подкатегориях). */
  async function assertSubcategory(trx: Kysely<DB>, id: string): Promise<void> {
    const row = await trx
      .selectFrom('categories')
      .select(['id', 'parent_id'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (row === undefined) {
      throw badRequest('Категория не найдена', { category_id: 'не найдена' });
    }
    if (row.parent_id === null) {
      throw badRequest('Товар привязывается только к подкатегории', {
        category_id: 'нужна подкатегория, а не корневая категория',
      });
    }
  }

  async function assertSupplierExists(trx: Kysely<DB>, id: string): Promise<void> {
    const row = await trx
      .selectFrom('suppliers')
      .select('id')
      .where('id', '=', id)
      .executeTakeFirst();
    if (row === undefined) throw badRequest('Поставщик не найден', { supplier_id: 'не найден' });
  }

  async function supplierResult(trx: Kysely<DB>, supplier: Supplier): Promise<SupplierWriteResult> {
    const categories = await trx
      .selectFrom('supplier_categories')
      .select('category_id')
      .where('supplier_id', '=', supplier.id)
      .orderBy('category_id')
      .execute();
    const contacts = await trx
      .selectFrom('supplier_contacts')
      .selectAll()
      .where('supplier_id', '=', supplier.id)
      .orderBy('sort_order')
      .orderBy('id')
      .execute();
    return {
      supplier,
      category_ids: categories.map((row) => row.category_id),
      contacts,
      contact_warnings: supplierContactWarnings(supplier),
    };
  }

  async function replaceSupplierCategories(
    trx: Kysely<DB>,
    supplierId: string,
    ids: readonly string[],
  ): Promise<void> {
    await trx.deleteFrom('supplier_categories').where('supplier_id', '=', supplierId).execute();
    if (ids.length > 0) {
      await trx
        .insertInto('supplier_categories')
        .values(ids.map((categoryId) => ({ supplier_id: supplierId, category_id: categoryId })))
        .execute();
    }
  }

  async function replaceSupplierContacts(
    trx: Kysely<DB>,
    supplierId: string,
    contacts: readonly { readonly type: ContactType; readonly value: string }[],
  ): Promise<void> {
    await trx.deleteFrom('supplier_contacts').where('supplier_id', '=', supplierId).execute();
    if (contacts.length > 0) {
      await trx
        .insertInto('supplier_contacts')
        .values(
          contacts.map((contact, index) => ({
            supplier_id: supplierId,
            type: contact.type,
            value: contact.value,
            sort_order: index,
          })),
        )
        .execute();
    }
  }

  async function enqueue(trx: Kysely<DB>, job: ImagesProcessJob): Promise<void> {
    await deps.jobs.enqueueImage(trx, job);
  }

  /**
   * У правки категории нарушения дерева относятся к `parent_id`: категория с поставщиками
   * должна остаться корневой, с товарами — подкатегорией (триггер categories_check_tree).
   */
  const categoryContext: CatalogErrorContext = {
    fields: {
      supplier_categories_root_check: 'parent_id',
      products_category_check: 'parent_id',
      tiles_target_root_check: 'parent_id',
    },
  };

  /** Правка товара по изменённым полям: ссылки, пара цен, аудит, предупреждения. */
  async function updateProductRow(
    trx: Kysely<DB>,
    actor: CatalogActor,
    before: ProductRow,
    patch: Partial<ProductRow>,
  ): Promise<ProductWriteResult> {
    const changed = changedFields(before, patch);
    if (changed.supplier_id !== undefined) await assertSupplierExists(trx, changed.supplier_id);
    if (changed.category_id !== undefined) await assertSubcategory(trx, changed.category_id);
    const merged = { ...before, ...changed };
    if (merged.old_price_rub !== null && merged.old_price_rub <= merged.price_rub) {
      throw badRequest('Старая цена должна быть больше цены', {
        old_price_rub: 'старая цена должна быть больше цены',
      });
    }
    if (Object.keys(changed).length === 0) {
      return { product: before, contact_warnings: productContactWarnings(before) };
    }
    const product = await trx
      .updateTable('products')
      .set(changed)
      .where('id', '=', before.id)
      .returning(PRODUCT_COLUMNS)
      .executeTakeFirstOrThrow();
    if (!before.is_hot && product.is_hot) {
      // Фото, обработанные до Hot, не прогреты в пресете карусели `hot` (9326). Новые фото
      // прогреет их собственная задача: worker читает is_hot уже после записи фото.
      await enqueue(trx, { target: 'product_hot', product_id: product.id });
    }
    await writeAudit(trx, actor, {
      action: 'update',
      entity: 'products',
      entityId: before.id,
      diff: diffOf(before, changed),
    });
    return { product, contact_warnings: productContactWarnings(product) };
  }

  const writer: CatalogWriter = {
    async transaction(fn) {
      return executor.isTransaction
        ? fn(writer)
        : executor.transaction().execute((trx) => fn(bindWriter(deps, trx)));
    },

    // ─── Категории ───

    async createCategory(actor, input) {
      const data = parseInput(adminCategoryCreateSchema, input);
      return run(async (trx) => {
        if (data.parent_id !== null) await assertParent(trx, data.parent_id);
        const sortOrder =
          data.sort_order ?? (await nextSortOrder(trx, siblingsScope(data.parent_id)));
        const row = await trx
          .insertInto('categories')
          .values({
            parent_id: data.parent_id,
            title: text(data.title),
            sort_order: sortOrder,
            is_active: data.is_active,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        await writeAudit(trx, actor, {
          action: 'create',
          entity: 'categories',
          entityId: row.id,
          diff: snapshotDiff(row, CATEGORY_AUDIT, 'create'),
        });
        return row;
      }, categoryContext);
    },

    async updateCategory(actor, id, input) {
      const data = parseInput(adminCategoryUpdateSchema, input);
      return run(async (trx) => {
        const before = await lockCategory(trx, id);
        const changed = changedFields(before, {
          ...data,
          ...(data.title === undefined ? {} : { title: text(data.title) }),
        });
        if (changed.parent_id != null) {
          await assertParent(trx, changed.parent_id, before.id);
          // Плитка открывает экран корневой категории с подкатегориями [9298]: цель плитки
          // остаётся корневой (как в createTile/updateTile). Подкатегории и поставщики
          // проверяет триггер categories_check_tree, плитки — он же с миграции 20260927100200;
          // здесь — понятный текст для формы до записи.
          await assertNoTiles(trx, before.id);
        }
        if (Object.keys(changed).length === 0) return before;
        const row = await trx
          .updateTable('categories')
          .set(changed)
          .where('id', '=', before.id)
          .returningAll()
          .executeTakeFirstOrThrow();
        await writeAudit(trx, actor, {
          action: 'update',
          entity: 'categories',
          entityId: before.id,
          diff: diffOf(before, changed),
        });
        return row;
      }, categoryContext);
    },

    async deleteCategory(actor, id) {
      return run(async (trx) => {
        const before = await lockCategory(trx, id);
        const { rows } = await sql<{ children: number; products: number; tiles: number }>`
          SELECT
            (SELECT count(*)::int FROM categories WHERE parent_id = ${before.id}) AS children,
            (SELECT count(*)::int FROM products WHERE category_id = ${before.id}) AS products,
            (SELECT count(*)::int FROM tiles WHERE target_id = ${before.id}) AS tiles
        `.execute(trx);
        const refs = rows[0] ?? { children: 0, products: 0, tiles: 0 };
        // Причины — и в `fields`: админка показывает их модератору рядом со своей подсказкой.
        const blockers: Record<string, string> = {
          ...(refs.children > 0 ? { children: `подкатегорий: ${refs.children}` } : {}),
          ...(refs.products > 0 ? { products: `товаров: ${refs.products}` } : {}),
          ...(refs.tiles > 0 ? { tiles: `плиток: ${refs.tiles}` } : {}),
        };
        if (Object.keys(blockers).length > 0) {
          throw conflict(
            `Категорию нельзя удалить — ${Object.values(blockers).join(', ')}`,
            blockers,
          );
        }
        await trx.deleteFrom('categories').where('id', '=', before.id).execute();
        await writeAudit(trx, actor, {
          action: 'delete',
          entity: 'categories',
          entityId: before.id,
          diff: snapshotDiff(before, CATEGORY_AUDIT, 'delete'),
        });
      });
    },

    async reorderCategories(actor, input) {
      const data = parseInput(adminCategoryReorderSchema, input);
      return run(async (trx) => {
        if (data.parent_id !== null) {
          await lockCategory(trx, data.parent_id);
        }
        const changed = await applyOrder(trx, siblingsScope(data.parent_id), data.ids, {
          complete: true,
        });
        if (changed) {
          await writeAudit(trx, actor, {
            action: 'reorder',
            entity: 'categories',
            entityId: data.parent_id,
            diff: { ids: data.ids },
          });
        }
      });
    },

    async setCategoryImage(actor, id, uploadKey) {
      const key = uploadKeyOf(uploadKey);
      return run(async (trx) => {
        const category = await lockCategory(trx, id);
        // Ожидаемая загрузка — до задачи и в той же транзакции: worker запишет только её.
        await trx
          .updateTable('categories')
          .set({ image_upload_key: key })
          .where('id', '=', category.id)
          .execute();
        await enqueue(trx, { target: 'category_image', category_id: category.id, upload_key: key });
        await writeAudit(trx, actor, {
          action: 'image_upload',
          entity: 'categories',
          entityId: category.id,
          diff: { upload_key: key },
        });
      });
    },

    async removeCategoryImage(actor, id) {
      return run(async (trx) => {
        const before = await lockCategory(trx, id);
        // Удаление снимает и ожидаемую загрузку: задача в очереди её уже не запишет.
        if (before.image_key === null && before.image_upload_key === null) return before;
        const row = await trx
          .updateTable('categories')
          .set({ image_key: null, image_upload_key: null })
          .where('id', '=', before.id)
          .returningAll()
          .executeTakeFirstOrThrow();
        await writeAudit(trx, actor, {
          action: 'image_remove',
          entity: 'categories',
          entityId: before.id,
          diff: removedImageDiff(before.image_key, before.image_upload_key),
        });
        return row;
      });
    },

    // ─── Плитки ───

    async createTile(actor, input) {
      const data = parseInput(adminTileCreateSchema, input);
      return run(async (trx) => {
        if (data.target_id !== null) await assertRootCategories(trx, [data.target_id], 'target_id');
        const sortOrder = data.sort_order ?? (await nextSortOrder(trx, TILES_SCOPE));
        const row = await trx
          .insertInto('tiles')
          .values({
            title: text(data.title),
            target_type: data.target_type,
            target_id: data.target_id,
            sort_order: sortOrder,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        await writeAudit(trx, actor, {
          action: 'create',
          entity: 'tiles',
          entityId: row.id,
          diff: snapshotDiff(row, TILE_AUDIT, 'create'),
        });
        return row;
      });
    },

    async updateTile(actor, id, input) {
      const data = parseInput(adminTileUpdateSchema, input);
      return run(async (trx) => {
        const before = await lockTile(trx, id);
        const changed = changedFields(before, {
          ...data,
          ...(data.title === undefined ? {} : { title: text(data.title) }),
        });
        const merged = { ...before, ...changed };
        if ((merged.target_type === 'category') !== (merged.target_id !== null)) {
          throw badRequest('target_id задаётся только для target_type = category', {
            target_id: 'задаётся только для target_type = category',
          });
        }
        if (changed.target_id != null) {
          // Плитка открывает экран категории с подкатегориями [9298] — цель только корневая.
          await assertRootCategories(trx, [changed.target_id], 'target_id');
        }
        if (Object.keys(changed).length === 0) return before;
        const row = await trx
          .updateTable('tiles')
          .set(changed)
          .where('id', '=', before.id)
          .returningAll()
          .executeTakeFirstOrThrow();
        await writeAudit(trx, actor, {
          action: 'update',
          entity: 'tiles',
          entityId: before.id,
          diff: diffOf(before, changed),
        });
        return row;
      });
    },

    async deleteTile(actor, id) {
      return run(async (trx) => {
        const before = await lockTile(trx, id);
        await trx.deleteFrom('tiles').where('id', '=', before.id).execute();
        await writeAudit(trx, actor, {
          action: 'delete',
          entity: 'tiles',
          entityId: before.id,
          diff: snapshotDiff(before, TILE_AUDIT, 'delete'),
        });
      });
    },

    async reorderTiles(actor, ids) {
      const list = parseInput(uuidListSchema, ids);
      return run(async (trx) => {
        if (await applyOrder(trx, TILES_SCOPE, list, { complete: false })) {
          await writeAudit(trx, actor, {
            action: 'reorder',
            entity: 'tiles',
            entityId: null,
            diff: { ids: list },
          });
        }
      });
    },

    async setTileImage(actor, id, uploadKey) {
      const key = uploadKeyOf(uploadKey);
      return run(async (trx) => {
        const tile = await lockTile(trx, id);
        await trx
          .updateTable('tiles')
          .set({ image_upload_key: key })
          .where('id', '=', tile.id)
          .execute();
        await enqueue(trx, { target: 'tile_image', tile_id: tile.id, upload_key: key });
        await writeAudit(trx, actor, {
          action: 'image_upload',
          entity: 'tiles',
          entityId: tile.id,
          diff: { upload_key: key },
        });
      });
    },

    async removeTileImage(actor, id) {
      return run(async (trx) => {
        const before = await lockTile(trx, id);
        if (before.image_key === null && before.image_upload_key === null) return before;
        const row = await trx
          .updateTable('tiles')
          .set({ image_key: null, image_upload_key: null })
          .where('id', '=', before.id)
          .returningAll()
          .executeTakeFirstOrThrow();
        await writeAudit(trx, actor, {
          action: 'image_remove',
          entity: 'tiles',
          entityId: before.id,
          diff: removedImageDiff(before.image_key, before.image_upload_key),
        });
        return row;
      });
    },

    // ─── FAQ приложения ───

    async createFaqItem(actor, input) {
      const data = parseInput(adminFaqItemCreateSchema, input);
      return run(async (trx) => {
        const sortOrder = data.sort_order ?? (await nextSortOrder(trx, FAQ_SCOPE));
        const row = await trx
          .insertInto('faq_items')
          .values({
            question: text(data.question),
            answer_blocks: JSON.stringify(data.answer_blocks),
            sort_order: sortOrder,
            is_active: data.is_active,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        await writeAudit(trx, actor, {
          action: 'create',
          entity: 'faq_items',
          entityId: row.id,
          diff: snapshotDiff(row, FAQ_AUDIT, 'create'),
        });
        return row;
      });
    },

    async updateFaqItem(actor, id, input) {
      const data = parseInput(adminFaqItemUpdateSchema, input);
      return run(async (trx) => {
        const before = await lockFaqItem(trx, id);
        const changed = changedFields(before, {
          ...data,
          ...(data.question === undefined ? {} : { question: text(data.question) }),
        });
        if (Object.keys(changed).length === 0) return before;
        const { answer_blocks: blocks, ...rest } = changed;
        const row = await trx
          .updateTable('faq_items')
          .set({
            ...rest,
            ...(blocks === undefined ? {} : { answer_blocks: JSON.stringify(blocks) }),
          })
          .where('id', '=', before.id)
          .returningAll()
          .executeTakeFirstOrThrow();
        await writeAudit(trx, actor, {
          action: 'update',
          entity: 'faq_items',
          entityId: before.id,
          diff: diffOf(before, changed),
        });
        return row;
      });
    },

    async deleteFaqItem(actor, id) {
      return run(async (trx) => {
        const before = await lockFaqItem(trx, id);
        await trx.deleteFrom('faq_items').where('id', '=', before.id).execute();
        await writeAudit(trx, actor, {
          action: 'delete',
          entity: 'faq_items',
          entityId: before.id,
          diff: snapshotDiff(before, FAQ_AUDIT, 'delete'),
        });
      });
    },

    async reorderFaqItems(actor, ids) {
      const list = parseInput(uuidListSchema, ids);
      return run(async (trx) => {
        if (await applyOrder(trx, FAQ_SCOPE, list, { complete: false })) {
          await writeAudit(trx, actor, {
            action: 'reorder',
            entity: 'faq_items',
            entityId: null,
            diff: { ids: list },
          });
        }
      });
    },

    // ─── Поставщики ───

    async createSupplier(actor, input) {
      const data = parseInput(catalogSupplierCreateSchema, input);
      const name = text(data.name);
      const categoryIds = [...new Set(data.category_ids)].sort();
      const contacts = normalizeContacts(data.contacts);
      return run(async (trx) => {
        await assertRootCategories(trx, categoryIds, 'category_ids');
        const sortOrder = data.sort_order ?? (await nextSortOrder(trx, SUPPLIERS_SCOPE));
        const supplier = await trx
          .insertInto('suppliers')
          .values({
            name,
            description: optionalText(data.description),
            sort_order: sortOrder,
            is_active: data.is_active,
            is_top: data.is_top,
            source: data.source,
            external_ref: data.external_ref,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        await replaceSupplierCategories(trx, supplier.id, categoryIds);
        await replaceSupplierContacts(trx, supplier.id, contacts);
        const result = await supplierResult(trx, supplier);
        await writeAudit(trx, actor, {
          action: 'create',
          entity: 'suppliers',
          entityId: supplier.id,
          diff: {
            ...snapshotDiff(supplier, SUPPLIER_AUDIT, 'create'),
            category_ids: [null, categoryIds],
            contacts: [null, contacts],
          },
        });
        return result;
      });
    },

    async updateSupplier(actor, id, input) {
      const data = parseInput(adminSupplierUpdateSchema, input);
      const contacts = data.contacts === undefined ? undefined : normalizeContacts(data.contacts);
      const categoryIds =
        data.category_ids === undefined ? undefined : [...new Set(data.category_ids)].sort();
      return run(async (trx) => {
        const before = await lockSupplier(trx, id);
        const current = await supplierResult(trx, before);
        const changed = changedFields(before, {
          ...(data.name === undefined ? {} : { name: text(data.name) }),
          ...(data.description === undefined
            ? {}
            : { description: optionalText(data.description) }),
          ...(data.sort_order === undefined ? {} : { sort_order: data.sort_order }),
          ...(data.is_active === undefined ? {} : { is_active: data.is_active }),
          ...(data.is_top === undefined ? {} : { is_top: data.is_top }),
        });
        const diff: AuditDiff = diffOf(before, changed);

        let supplier = before;
        if (Object.keys(changed).length > 0) {
          supplier = await trx
            .updateTable('suppliers')
            .set(changed)
            .where('id', '=', before.id)
            .returningAll()
            .executeTakeFirstOrThrow();
        }
        if (categoryIds !== undefined && !sameValue(categoryIds, current.category_ids)) {
          await assertRootCategories(trx, categoryIds, 'category_ids');
          await replaceSupplierCategories(trx, before.id, categoryIds);
          diff.category_ids = [current.category_ids, categoryIds];
        }
        const currentContacts = current.contacts.map(({ type, value }) => ({ type, value }));
        if (contacts !== undefined && !sameValue(contacts, currentContacts)) {
          await replaceSupplierContacts(trx, before.id, contacts);
          diff.contacts = [currentContacts, contacts];
        }
        if (Object.keys(diff).length === 0) return current;
        await writeAudit(trx, actor, {
          action: 'update',
          entity: 'suppliers',
          entityId: before.id,
          diff,
        });
        return supplierResult(trx, supplier);
      });
    },

    async deleteSupplier(actor, id) {
      return run(async (trx) => {
        const before = await lockSupplier(trx, id);
        const products = await trx
          .selectFrom('products')
          .select((eb) => eb.fn.countAll<number>().as('count'))
          .where('supplier_id', '=', before.id)
          .executeTakeFirstOrThrow();
        if (Number(products.count) > 0) {
          throw conflict(
            `У поставщика есть товары (${products.count}): удалите их или выключите поставщика`,
            { products: `товаров: ${products.count}` },
          );
        }
        const current = await supplierResult(trx, before);
        await trx.deleteFrom('suppliers').where('id', '=', before.id).execute();
        await writeAudit(trx, actor, {
          action: 'delete',
          entity: 'suppliers',
          entityId: before.id,
          diff: {
            ...snapshotDiff(before, SUPPLIER_AUDIT, 'delete'),
            category_ids: [current.category_ids, null],
            contacts: [current.contacts.map(({ type, value }) => ({ type, value })), null],
          },
        });
      });
    },

    async reorderSuppliers(actor, ids) {
      const list = parseInput(uuidListSchema, ids);
      return run(async (trx) => {
        if (await applyOrder(trx, SUPPLIERS_SCOPE, list, { complete: false })) {
          await writeAudit(trx, actor, {
            action: 'reorder',
            entity: 'suppliers',
            entityId: null,
            diff: { ids: list },
          });
        }
      });
    },

    async setSupplierAvatar(actor, id, uploadKey) {
      const key = uploadKeyOf(uploadKey);
      return run(async (trx) => {
        const supplier = await lockSupplier(trx, id);
        await trx
          .updateTable('suppliers')
          .set({ avatar_upload_key: key })
          .where('id', '=', supplier.id)
          .execute();
        await enqueue(trx, {
          target: 'supplier_avatar',
          supplier_id: supplier.id,
          upload_key: key,
        });
        await writeAudit(trx, actor, {
          action: 'image_upload',
          entity: 'suppliers',
          entityId: supplier.id,
          diff: { upload_key: key },
        });
      });
    },

    async removeSupplierAvatar(actor, id) {
      return run(async (trx) => {
        const before = await lockSupplier(trx, id);
        if (before.avatar_key === null && before.avatar_upload_key === null) {
          return supplierResult(trx, before);
        }
        const supplier = await trx
          .updateTable('suppliers')
          .set({
            avatar_key: null,
            avatar_w: null,
            avatar_h: null,
            avatar_thumbhash: null,
            avatar_upload_key: null,
          })
          .where('id', '=', before.id)
          .returningAll()
          .executeTakeFirstOrThrow();
        await writeAudit(trx, actor, {
          action: 'image_remove',
          entity: 'suppliers',
          entityId: before.id,
          diff: removedImageDiff(before.avatar_key, before.avatar_upload_key, 'avatar_key'),
        });
        return supplierResult(trx, supplier);
      });
    },

    async setReadySupplierAvatar(actor, id, input) {
      const image = parseInput(preparedImageSchema, input);
      return run(async (trx) => {
        const supplier = await lockSupplier(trx, id);
        if (supplier.avatar_key !== null || supplier.avatar_upload_key !== null) return false;
        await trx
          .updateTable('suppliers')
          .set({
            avatar_key: image.key,
            avatar_w: image.width,
            avatar_h: image.height,
            avatar_thumbhash: Buffer.from(image.thumbhash, 'base64'),
          })
          .where('id', '=', supplier.id)
          .execute();
        await writeAudit(trx, actor, {
          action: 'image_processed',
          entity: 'suppliers',
          entityId: supplier.id,
          diff: { avatar_key: image.key, imported_ready: true },
        });
        return true;
      });
    },

    // ─── Товары ───

    async createProduct(actor, input) {
      const data = parseInput(catalogProductCreateSchema, input);
      return run(async (trx) => {
        await assertSupplierExists(trx, data.supplier_id);
        await assertSubcategory(trx, data.category_id);
        const product = await trx
          .insertInto('products')
          .values({
            supplier_id: data.supplier_id,
            category_id: data.category_id,
            title: text(data.title),
            description: optionalText(data.description),
            price_rub: data.price_rub,
            old_price_rub: data.old_price_rub,
            is_hot: data.is_hot,
            status: data.status,
            source: data.source,
            external_ref: data.external_ref,
          })
          .returning(PRODUCT_COLUMNS)
          .executeTakeFirstOrThrow();
        await writeAudit(trx, actor, {
          action: 'create',
          entity: 'products',
          entityId: product.id,
          diff: snapshotDiff(product, PRODUCT_AUDIT, 'create'),
        });
        return { product, contact_warnings: productContactWarnings(product) };
      });
    },

    async updateProduct(actor, id, input) {
      const data = parseInput(adminProductUpdateSchema, input);
      return run(async (trx) => {
        const before = await lockProduct(trx, id);
        return updateProductRow(trx, actor, before, {
          ...data,
          ...(data.title === undefined ? {} : { title: text(data.title) }),
          ...(data.description === undefined
            ? {}
            : { description: optionalText(data.description) }),
        });
      });
    },

    async setProductStatus(actor, id, status) {
      const parsed = parseInput(productStatusSchema, status);
      return run(async (trx) => {
        const before = await lockProduct(trx, id);
        return updateProductRow(trx, actor, before, { status: parsed });
      });
    },

    async deleteProduct(actor, id) {
      return run(async (trx) => {
        const before = await lockProduct(trx, id);
        await trx.deleteFrom('products').where('id', '=', before.id).execute();
        await writeAudit(trx, actor, {
          action: 'delete',
          entity: 'products',
          entityId: before.id,
          diff: snapshotDiff(before, PRODUCT_AUDIT, 'delete'),
        });
      });
    },

    async addProductImage(actor, productId, uploadKey) {
      const key = uploadKeyOf(uploadKey);
      return run(async (trx) => {
        const product = await lockProduct(trx, productId);
        const sortOrder = await nextSortOrder(trx, imagesScope(product.id));
        const image = await trx
          .insertInto('product_images')
          .values({
            product_id: product.id,
            upload_key: key,
            status: 'pending',
            sort_order: sortOrder,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        await enqueue(trx, { target: 'product_image', image_id: image.id });
        await writeAudit(trx, actor, {
          action: 'image_upload',
          entity: 'product_images',
          entityId: image.id,
          diff: { product_id: product.id, upload_key: key },
        });
        return image;
      });
    },

    async deleteProductImage(actor, productId, imageId) {
      return run(async (trx) => {
        const product = await lockProduct(trx, productId);
        const image = await trx
          .deleteFrom('product_images')
          .where('id', '=', uuidOf(imageId, 'imageId'))
          .where('product_id', '=', product.id)
          .returningAll()
          .executeTakeFirst();
        if (image === undefined) throw notFound('Фото', imageId);
        await writeAudit(trx, actor, {
          action: 'delete',
          entity: 'product_images',
          entityId: image.id,
          diff: snapshotDiff(image, ['product_id', 'upload_key', 's3_key', 'status'], 'delete'),
        });
      });
    },

    async addReadyProductImage(actor, productId, input) {
      const prepared = parseInput(preparedImageSchema, input);
      return run(async (trx) => {
        const product = await lockProduct(trx, productId);
        const existing = await trx
          .selectFrom('product_images')
          .selectAll()
          .where('product_id', '=', product.id)
          .where('s3_key', '=', prepared.key)
          .where('status', '=', 'ready')
          .executeTakeFirst();
        if (existing !== undefined) return { image: existing, created: false };
        const image = await trx
          .insertInto('product_images')
          .values({
            product_id: product.id,
            s3_key: prepared.key,
            status: 'ready',
            width: prepared.width,
            height: prepared.height,
            thumbhash: Buffer.from(prepared.thumbhash, 'base64'),
            sort_order: await nextSortOrder(trx, imagesScope(product.id)),
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        if (product.is_hot) await enqueue(trx, { target: 'product_hot', product_id: product.id });
        await writeAudit(trx, actor, {
          action: 'image_processed',
          entity: 'product_images',
          entityId: image.id,
          diff: { product_id: product.id, s3_key: prepared.key, imported_ready: true },
        });
        return { image, created: true };
      });
    },

    async reorderProductImages(actor, productId, ids) {
      const list = parseInput(uuidListSchema, ids);
      return run(async (trx) => {
        const product = await lockProduct(trx, productId);
        if (await applyOrder(trx, imagesScope(product.id), list, { complete: true })) {
          await writeAudit(trx, actor, {
            action: 'reorder',
            entity: 'product_images',
            entityId: product.id,
            diff: { ids: list },
          });
        }
      });
    },
  };

  return writer;
}
